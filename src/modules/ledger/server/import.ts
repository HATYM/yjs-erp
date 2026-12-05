import { randomUUID } from "node:crypto";
import { readSheet, SheetReadError } from "@/io/xlsx";
import type { ImportIssue } from "@/io/types";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import { TERMS, type DocKind } from "../lib";
import { DOC_REQUIRED, MAX_IMPORT_ROWS, parseDocumentRows, parsePaymentRows, payRequired, type OpenDocRef, type PartnerRef } from "../io/imports";
import type { ImportInput } from "../schema";
import { createDocumentTx, registerPartnerPaymentTx, type Context } from "./services";

// 권한은 검사하지 않는다. actions.ts 의 authorizedAction 을 통해서만 호출할 것.
const IMPORT_TX = { maxWait: 15_000, timeout: 120_000 };

export const listPartnerRefs = (db: Db | Tx) =>
  db.partner.findMany({ select: { id: true, name: true, bizNo: true, isSales: true, isPurchase: true, isActive: true, termDays: true }, orderBy: { name: "asc" } }) as Promise<PartnerRef[]>;

const openDocs = (db: Db | Tx, kind: DocKind) => db.$queryRaw<OpenDocRef[]>`
  SELECT b.id::text, b."docNo", b."partnerId"::text AS "partnerId", b."docDate"::text AS "docDate", b.balance
  FROM document_balance b WHERE b.kind = ${kind}::"DocKind" AND b.balance > 0
  ORDER BY b."dueDate", b."docDate", b."docNo", b.id`;

async function parse(db: Db | Tx, input: ImportInput, today: string) {
  const bytes = Buffer.from(input.file, "base64");
  const kind = input.kind;
  const required = input.type === "documents" ? DOC_REQUIRED : payRequired(kind);
  let rows;
  try {
    rows = await readSheet(new Uint8Array(bytes), required, MAX_IMPORT_ROWS);
  } catch (e) {
    if (e instanceof SheetReadError) throw new BusinessError("IMPORT_FILE", e.message, "file");
    throw e;
  }
  if (!rows.length) throw new BusinessError("IMPORT_EMPTY", "양식에 입력된 줄이 없습니다. 머리글 아래에 내용을 입력하세요.", "file");
  const partners = await listPartnerRefs(db);
  if (input.type === "documents") {
    const [company, taken] = await Promise.all([
      db.company.findFirstOrThrow({ select: { vatRounding: true } }),
      db.document.findMany({ where: { kind, deletedAt: null, NOT: { taxInvoiceNo: "" } }, select: { taxInvoiceNo: true } }),
    ]);
    return { type: "documents" as const, ...parseDocumentRows(kind, rows, { partners, today, rounding: company.vatRounding, takenTaxInvoiceNos: new Set(taken.map((d) => d.taxInvoiceNo)) }) };
  }
  return { type: "payments" as const, ...parsePaymentRows(kind, rows, { partners, openDocs: await openDocs(db, kind), today }) };
}

export type ImportPreview = {
  type: "documents" | "payments"; count: number; issues: ImportIssue[];
  items: { rows: string; partner: string; date: string; summary: string; amount: string; detail: string }[];
};

/** 저장하지 않고 읽기·검증 결과만 돌려준다 */
export async function previewImport(db: Db, input: ImportInput, ctx: Context): Promise<ImportPreview> {
  const r = await parse(db, input, ctx.today);
  const items = r.type === "documents"
    ? r.drafts.map((d) => ({
      rows: d.rows.join(", "), partner: d.partner, date: d.input.docDate,
      summary: `${d.input.lines[0]!.itemName}${d.input.lines.length > 1 ? ` 외 ${d.input.lines.length - 1}건` : ""}`,
      amount: d.total.toString(), detail: `공급가 ${d.supply.toLocaleString("ko-KR")} · 부가세 ${d.vat.toLocaleString("ko-KR")} · 만기 ${d.input.dueDate}`,
    }))
    : r.drafts.map((d) => ({
      rows: String(d.row), partner: d.partner, date: d.payDate, summary: d.allocations.map((a) => a.docNo).join(", "),
      amount: d.amount.toString(), detail: d.allocations.map((a) => `${a.docNo} ${a.amount.toLocaleString("ko-KR")}`).join(" · "),
    }));
  return { type: r.type, count: r.count, issues: r.issues.slice(0, 200), items: items.slice(0, 300) };
}

/**
 * 한 트랜잭션으로 모두 저장하거나 하나도 저장하지 않는다. 같은 idempotencyKey 로 다시 보내면 처음 결과를 돌려준다.
 * 저장 직전에 다시 읽고 검증하므로 미리보기 뒤에 다른 사람이 바꾼 내용도 반영된다.
 */
export async function commitImport(db: Db, input: ImportInput, ctx: Context) {
  const t = TERMS[input.kind];
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
    const done = await tx.auditLog.findFirst({ where: { entity: "Import", entityId: input.idempotencyKey } });
    if (done) {
      if (done.actorId !== ctx.actorId) throw new BusinessError("DUPLICATE", "이미 처리된 요청입니다. 화면을 새로 고친 뒤 다시 올리세요.");
      const { count, refs } = done.after as { count: number; refs: string[] };
      return { count, refs };
    }
    const r = await parse(tx, input, ctx.today);
    if (r.issues.length)
      throw new BusinessError("IMPORT_INVALID", `확인할 줄이 ${r.issues.length}개 있어 하나도 등록하지 않았습니다. 미리보기를 다시 하고 고친 뒤 올리세요.`);
    const refs: string[] = [];
    if (r.type === "documents") {
      for (const d of r.drafts) refs.push((await createDocumentTx(tx, { ...d.input, idempotencyKey: undefined }, ctx)).docNo);
    } else {
      for (const p of r.drafts) {
        await registerPartnerPaymentTx(tx, {
          kind: input.kind, partnerId: p.partnerId, payDate: p.payDate, method: p.method, memo: p.memo, idempotencyKey: randomUUID(),
          allocations: p.allocations.map((a) => ({ documentId: a.documentId, amount: a.amount })),
        }, ctx);
        refs.push(`${p.row}행`);
      }
    }
    const summary = { count: refs.length, refs, kind: input.kind, type: input.type, file: input.name, label: `${input.type === "documents" ? t.doc : t.pay} 엑셀 등록` };
    await recordAudit(tx, { actorId: ctx.actorId, action: "IMPORT", entity: "Import", entityId: input.idempotencyKey, after: summary });
    return { count: refs.length, refs };
  }, IMPORT_TX);
}
