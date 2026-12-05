import { fromDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import { buildStatement, mergeStatements, METHOD_LABEL, TERMS, type DocKind, type LedgerEntry } from "../lib";

/** 거래처 원장. 삭제한 전표와 취소한 결제는 뺀다 */
export async function getStatement(db: Db, partnerId: string, kind: DocKind, from = "", to = "") {
  const t = TERMS[kind];
  // 전표와 결제를 같은 시점으로 읽어 잔액이 어긋나지 않게 한다.
  const [docs, allocations] = await db.$transaction([
    db.document.findMany({ where: { partnerId, kind, deletedAt: null }, include: { lines: { orderBy: { seq: "asc" } } } }),
    db.paymentAllocation.findMany({
      where: { document: { partnerId, kind, deletedAt: null }, payment: { canceledAt: null } },
      include: { payment: true, document: { select: { docNo: true } } },
    }),
  ], { isolationLevel: "RepeatableRead" });
  const entries: (LedgerEntry & { desc: string; supply: bigint | null; vat: bigint | null })[] = [
    ...docs.map((d) => ({
      type: "DOCUMENT" as const, date: fromDbDate(d.docDate), amount: d.totalAmount, order: d.createdAt.toISOString() + d.id, ref: d.id,
      supply: d.supplyAmount, vat: d.vatAmount,
      desc: `${t.doc} ${d.docNo} · ${d.lines[0]?.itemName ?? ""}${d.lines.length > 1 ? ` 외 ${d.lines.length - 1}건` : ""}`,
    })),
    ...allocations.map(({ amount, payment: p, document, documentId }) => ({
      type: "PAYMENT" as const, date: fromDbDate(p.payDate), amount, order: p.createdAt.toISOString() + p.id, ref: documentId,
      supply: null, vat: null,
      desc: `${t.pay} (${METHOD_LABEL[p.method]}) · ${document.docNo}${p.memo ? ` ${p.memo}` : ""}`,
    })),
  ];
  const s = buildStatement(entries, from || undefined, to || undefined);
  const sum = (f: (r: (typeof s.rows)[number]) => bigint | null) => s.rows.reduce((t, r) => t + (f(r) ?? 0n), 0n);
  return { ...s, supply: sum((r) => r.supply), vat: sum((r) => r.vat) };
}
export type Statement = Awaited<ReturnType<typeof getStatement>>;

/** 미수채권·미지급금을 한 표로 본다 */
export async function getCombinedStatement(db: Db, partnerId: string, from = "", to = "") {
  const [ar, ap] = await Promise.all([getStatement(db, partnerId, "SALES", from, to), getStatement(db, partnerId, "PURCHASE", from, to)]);
  return mergeStatements(ar, ap);
}
export type CombinedStatement = Awaited<ReturnType<typeof getCombinedStatement>>;
