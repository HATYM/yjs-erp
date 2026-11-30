import { fromDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import { buildStatement, METHOD_LABEL, TERMS, type DocKind, type LedgerEntry } from "../lib";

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
  const entries: (LedgerEntry & { desc: string })[] = [
    ...docs.map((d) => ({
      type: "DOCUMENT" as const, date: fromDbDate(d.docDate), amount: d.totalAmount, order: d.createdAt.toISOString() + d.id, ref: d.id,
      desc: `${t.doc} ${d.docNo} · ${d.lines[0]?.itemName ?? ""}${d.lines.length > 1 ? ` 외 ${d.lines.length - 1}건` : ""}`,
    })),
    ...allocations.map(({ amount, payment: p, document, documentId }) => ({
      type: "PAYMENT" as const, date: fromDbDate(p.payDate), amount, order: p.createdAt.toISOString() + p.id, ref: documentId,
      desc: `${t.pay} (${METHOD_LABEL[p.method]}) · ${document.docNo}${p.memo ? ` ${p.memo}` : ""}`,
    })),
  ];
  return buildStatement(entries, from || undefined, to || undefined);
}
