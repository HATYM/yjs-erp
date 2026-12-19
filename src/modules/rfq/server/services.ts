import { randomUUID } from "node:crypto";
import { fromDbDate, toDbDate, todayKst } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { sendMail as realSendMail } from "@/lib/mail";
import { recordAudit } from "@/modules/audit";
import { formatRfqNo, greetingName, rfqDay, rfqFileName } from "../lib";
import { rfqMail, rfqWorkbook, type RfqDoc } from "../io/document";
import type { RfqInput, SendRfqInput, UpdateRfqInput, UpdateVendorInput, VendorData } from "../schema";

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
    rfqNo: rfq.rfqNo, title: rfq.title, requestDate: todayKst(rfq.createdAt), dueDate: rfq.dueDate ? fromDbDate(rfq.dueDate) : "", note: rfq.note,
    company: company?.name ?? "", senderName: user.name, senderEmail: user.email, senderPhone: user.phone,
    lines: rfq.lines.map(({ condition, pn, pn2, itemName, quantity, note }) => ({ condition, pn, pn2, itemName, quantity, note })),
  } satisfies Omit<RfqDoc, "partnerName" | "language">;
}

export type SendResult = { vendorId: string; vendorName: string; email: string; ok: boolean; error: string };
type Sender = typeof realSendMail;

/**
 * 고른 견적 업체마다 따로 메일을 보낸다(다른 업체 주소는 보이지 않는다). 답장은 보낸 직원에게 간다.
 * 한 곳이 실패해도 나머지는 보내고, 업체별 결과를 남긴다.
 */
export async function sendRfq(db: Db, input: SendRfqInput, ctx: Context, send: Sender = realSendMail): Promise<SendResult[]> {
  const base = await rfqDocBase(db, input.id, ctx.actorId);
  if (!base.lines.length) throw new BusinessError("NO_LINES", "품목이 없습니다. 품목을 입력한 뒤 보내세요.");
  const vendors = await db.rfqVendor.findMany({ where: { id: { in: input.vendorIds }, isActive: true, deletedAt: null } });
  if (vendors.length !== input.vendorIds.length)
    throw new BusinessError("VENDOR", "목록에 없거나 사용하지 않는 업체가 있습니다. 화면을 새로 고친 뒤 다시 고르세요.");

  const results: SendResult[] = [];
  for (const vid of input.vendorIds) {
    const v = vendors.find((x) => x.id === vid)!;
    const doc: RfqDoc = { ...base, partnerName: v.name, greeting: greetingName(v), language: "ko" };
    let error = "";
    try {
      const mail = rfqMail(doc);
      await send({
        to: v.email, replyTo: base.senderEmail, fromName: base.senderName, ...mail,
        attachments: [{ filename: `${rfqFileName(base.rfqNo, base.title)}.xlsx`, content: await rfqWorkbook(doc), contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }],
      });
    } catch (e) {
      error = e instanceof Error ? e.message.slice(0, 300) : "알 수 없는 오류";
    }
    await db.rfqSend.create({ data: { rfqId: input.id, vendorId: v.id, partnerName: v.name, email: v.email, language: "ko", ok: !error, error, sentBy: ctx.actorId } });
    results.push({ vendorId: v.id, vendorName: v.name, email: v.email, ok: !error, error });
  }
  await db.$transaction((tx) => recordAudit(tx, {
    actorId: ctx.actorId, action: "SEND", entity: "Rfq", entityId: input.id,
    after: { rfqNo: base.rfqNo, sent: results.filter((r) => r.ok).map((r) => r.vendorName), failed: results.filter((r) => !r.ok).map((r) => r.vendorName) },
  }));
  return results;
}

// ── 견적 업체 목록 ─────────────────────────────────
const DUP = (email: string) => new BusinessError("DUPLICATE", `이미 목록에 있는 이메일입니다(${email}). 목록에서 수정하세요.`, "email");
const VGONE = () => new BusinessError("NOT_FOUND", "없는 업체입니다. 목록을 새로 고치세요.");

/**
 * 붙여 넣은 업체를 목록에 넣는다. 같은 이메일이 있으면 그 업체의 구분·이름·담당자·직함을 새 값으로 고치고 다시 사용으로 바꾼다.
 * 지운 업체의 이메일이면 그 업체를 되살린다(추가로 센다). 새 업체는 목록 끝에 붙인다.
 */
export async function addVendors(db: Db, vendors: VendorData[], ctx: Context) {
  return db.$transaction(async (tx) => {
    const [top] = await tx.$queryRaw<{ next: number }[]>`SELECT coalesce(max("sortOrder"), 0)::int + 1 AS next FROM "RfqVendor"`;
    let order = top!.next;
    const added: string[] = [], updated: string[] = [], same: string[] = [];
    const seen = new Set<string>();
    for (const v of vendors) {
      const key = v.email.trim().toLowerCase();
      if (seen.has(key)) continue; // 붙여 넣은 표 안의 중복은 처음 것만
      seen.add(key);
      const [old] = await tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM "RfqVendor" WHERE lower(btrim(email)) = ${key} FOR UPDATE`;
      if (old) {
        const before = (await tx.rfqVendor.findUnique({ where: { id: old.id } }))!;
        const revived = before.deletedAt !== null;
        const changed = revived || before.sourcing !== v.sourcing || before.name !== v.name || before.contact !== v.contact || before.title !== v.title || !before.isActive;
        if (!changed) { same.push(v.name); continue; }
        const after = await tx.rfqVendor.update({
          where: { id: old.id },
          data: { sourcing: v.sourcing, name: v.name, contact: v.contact, title: v.title, isActive: true, deletedAt: null, ...(revived ? { sortOrder: order++ } : {}) },
        });
        await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "RfqVendor", entityId: old.id, before, after });
        if (revived) added.push(v.name); else updated.push(v.name);
        continue;
      }
      const row = await tx.rfqVendor.create({ data: { ...v, email: key, sortOrder: order++ } });
      await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "RfqVendor", entityId: row.id, after: v });
      added.push(v.name);
    }
    return { added: added.length, updated, same: same.length };
  });
}

export async function updateVendor(db: Db, { id, ...input }: UpdateVendorInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.rfqVendor.findUnique({ where: { id } });
    if (!before || before.deletedAt) throw VGONE();
    const dup = await tx.$queryRaw<{ deleted: boolean }[]>`SELECT "deletedAt" IS NOT NULL AS deleted FROM "RfqVendor" WHERE lower(btrim(email)) = lower(btrim(${input.email})) AND id <> ${id}::uuid LIMIT 1`;
    if (dup[0]?.deleted) throw new BusinessError("DUPLICATE", `지운 업체가 쓰던 이메일입니다(${input.email}). 위 '업체 추가'로 넣으면 그 업체가 다시 목록에 나옵니다.`, "email");
    if (dup[0]) throw DUP(input.email);
    const after = await tx.rfqVendor.update({ where: { id }, data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "RfqVendor", entityId: id, before, after });
  });
}

/**
 * 업체를 목록에서 지운다. 보낸 적이 없으면 행을 지우고, 보낸 적이 있으면 발송 기록이 가리키므로
 * 행은 남기고 deletedAt 을 채운다(발송 기록에는 이름·이메일이 복사돼 있어 그대로 보인다).
 */
export async function deleteVendor(db: Db, id: string, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.rfqVendor.findUnique({ where: { id }, include: { _count: { select: { sends: true } } } });
    if (!before || before.deletedAt) throw VGONE();
    if (before._count.sends) await tx.rfqVendor.update({ where: { id }, data: { deletedAt: new Date(), isActive: false } });
    else await tx.rfqVendor.delete({ where: { id } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "RfqVendor", entityId: id, before: { sourcing: before.sourcing, name: before.name, contact: before.contact, title: before.title, email: before.email } });
  });
}
