import { randomUUID } from "node:crypto";
import { fromDbDate, toDbDate } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { sendMail as realSendMail } from "@/lib/mail";
import { recordAudit } from "@/modules/audit";
import { formatRfqNo, languageOf, rfqDay, rfqFileName } from "../lib";
import { rfqMail, rfqWorkbook, type RfqDoc } from "../io/document";
import type { RfqInput, SendRfqInput, UpdateRfqInput } from "../schema";

// 권한은 검사하지 않는다. actions.ts 의 authorizedAction 을 통해서만 호출할 것.
type Context = { actorId: string; today: string };

const GONE = () => new BusinessError("NOT_FOUND", "이미 삭제되었거나 없는 견적요청입니다. 목록을 새로 고치세요.");
const data = (i: RfqInput) => ({ title: i.title, customerId: i.customerId, dueDate: i.dueDate ? toDbDate(i.dueDate) : null, note: i.note });
const lineRows = (lines: RfqInput["lines"]) => lines.map((l, i) => ({ ...l, seq: i + 1 }));
const snapshot = (tx: Tx, id: string) => tx.rfq.findUnique({
  where: { id }, include: { lines: { orderBy: { seq: "asc" }, select: { condition: true, pn: true, pn2: true, itemName: true, quantity: true, note: true } } },
});

async function checkCustomer(tx: Tx, customerId: string | null) {
  if (!customerId) return;
  const p = await tx.partner.findUnique({ where: { id: customerId } });
  if (!p?.isSales) throw new BusinessError("CUSTOMER", "고객은 매출처에서 고르세요. 거래처 관리에서 매출처로 표시되어 있는지 확인하세요.", "customerId");
}

/** 오늘 날짜로 번호를 매긴다(동시에 만들어도 겹치지 않는다) */
async function nextNo(tx: Tx, today: string) {
  const day = rfqDay(today);
  const [row] = await tx.$queryRaw<{ lastSeq: number }[]>`
    INSERT INTO "RfqCounter"(day, "lastSeq") VALUES (${day}, 1)
    ON CONFLICT (day) DO UPDATE SET "lastSeq" = "RfqCounter"."lastSeq" + 1 RETURNING "lastSeq"`;
  return formatRfqNo(day, row!.lastSeq);
}

export async function createRfq(db: Db, input: RfqInput, ctx: Context) {
  const id = randomUUID();
  return db.$transaction(async (tx) => {
    await checkCustomer(tx, input.customerId);
    const rfqNo = await nextNo(tx, ctx.today);
    await tx.rfq.create({ data: { ...data(input), id, rfqNo, createdBy: ctx.actorId, updatedBy: ctx.actorId, lines: { create: lineRows(input.lines) } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Rfq", entityId: id, after: await snapshot(tx, id) });
    return { id, rfqNo };
  });
}

export async function updateRfq(db: Db, { id, version, ...input }: UpdateRfqInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await snapshot(tx, id);
    if (!before || before.deletedAt) throw GONE();
    if (before.version !== version) throw new BusinessError("CONFLICT", "그사이 다른 사람이 수정했습니다. 견적요청을 다시 연 뒤 수정하세요.");
    await checkCustomer(tx, input.customerId);
    await tx.rfqLine.deleteMany({ where: { rfqId: id } });
    await tx.rfq.update({ where: { id }, data: { ...data(input), version: { increment: 1 }, updatedBy: ctx.actorId, lines: { create: lineRows(input.lines) } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Rfq", entityId: id, before, after: await snapshot(tx, id) });
    return { id, rfqNo: before.rfqNo };
  });
}

/** 숨긴다(soft delete). anyone=false 면 작성자 본인 것만 */
export async function deleteRfq(db: Db, id: string, ctx: Context, { anyone }: { anyone: boolean }) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Rfq" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await snapshot(tx, id);
    if (!before || before.deletedAt) throw GONE();
    if (!anyone && before.createdBy !== ctx.actorId) throw new BusinessError("FORBIDDEN", "본인이 만든 견적요청만 삭제할 수 있습니다. 삭제가 필요하면 관리자에게 요청하세요.");
    await tx.rfq.update({ where: { id }, data: { deletedAt: new Date(), updatedBy: ctx.actorId } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "Rfq", entityId: id, before });
  });
}

/** 메일·엑셀에 넣을 내용. 업체 이름·언어만 바꿔 여러 곳에 쓴다 */
export async function rfqDocBase(db: Db | Tx, id: string, actorId: string) {
  const [rfq, user, company] = await Promise.all([
    db.rfq.findFirst({ where: { id, deletedAt: null }, include: { lines: { orderBy: { seq: "asc" } } } }),
    db.user.findUniqueOrThrow({ where: { id: actorId }, select: { name: true, email: true, phone: true } }),
    db.company.findFirst({ select: { name: true } }),
  ]);
  if (!rfq) throw GONE();
  return {
    rfqNo: rfq.rfqNo, title: rfq.title, dueDate: rfq.dueDate ? fromDbDate(rfq.dueDate) : "", note: rfq.note,
    company: company?.name ?? "", senderName: user.name, senderEmail: user.email, senderPhone: user.phone,
    lines: rfq.lines.map(({ condition, pn, pn2, itemName, quantity, note }) => ({ condition, pn, pn2, itemName, quantity, note })),
  } satisfies Omit<RfqDoc, "partnerName" | "language">;
}

export type SendResult = { partnerId: string; partnerName: string; email: string; ok: boolean; error: string };
type Sender = typeof realSendMail;

/**
 * 고른 매입처마다 따로 메일을 보낸다(다른 업체 주소는 보이지 않는다). 답장은 보낸 직원에게 간다.
 * 한 곳이 실패해도 나머지는 보내고, 업체별 결과를 남긴다.
 */
export async function sendRfq(db: Db, input: SendRfqInput, ctx: Context, send: Sender = realSendMail): Promise<SendResult[]> {
  const base = await rfqDocBase(db, input.id, ctx.actorId);
  if (!base.lines.length) throw new BusinessError("NO_LINES", "품목이 없습니다. 품목을 입력한 뒤 보내세요.");
  const partners = await db.partner.findMany({ where: { id: { in: input.partnerIds } } });
  const bad = input.partnerIds.filter((pid) => !partners.some((p) => p.id === pid && p.isPurchase && p.isActive));
  if (bad.length) throw new BusinessError("VENDOR", "사용 중인 매입처만 고를 수 있습니다. 목록을 새로 고친 뒤 다시 고르세요.");
  const noMail = partners.filter((p) => !p.email.trim());
  if (noMail.length) throw new BusinessError("NO_EMAIL", `이메일이 없는 업체가 있습니다: ${noMail.map((p) => p.name).join(", ")}. 거래처 관리에서 이메일을 넣은 뒤 보내세요.`);

  const results: SendResult[] = [];
  for (const pid of input.partnerIds) {
    const p = partners.find((x) => x.id === pid)!;
    const language = languageOf(p.sourcing);
    const doc: RfqDoc = { ...base, partnerName: p.name, language };
    let error = "";
    try {
      const mail = rfqMail(doc);
      await send({
        to: p.email.trim(), replyTo: base.senderEmail, ...mail,
        attachments: [{ filename: `${rfqFileName(base.rfqNo, base.title)}.xlsx`, content: await rfqWorkbook(doc), contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
      });
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류";
    }
    await db.rfqSend.create({ data: { rfqId: input.id, partnerId: p.id, partnerName: p.name, email: p.email.trim(), language, ok: !error, error, sentBy: ctx.actorId } });
    results.push({ partnerId: p.id, partnerName: p.name, email: p.email.trim(), ok: !error, error });
  }
  await db.$transaction((tx) => recordAudit(tx, {
    actorId: ctx.actorId, action: "SEND", entity: "Rfq", entityId: input.id,
    after: { rfqNo: base.rfqNo, sent: results.filter((r) => r.ok).map((r) => r.partnerName), failed: results.filter((r) => !r.ok).map((r) => r.partnerName) },
  }));
  return results;
}
