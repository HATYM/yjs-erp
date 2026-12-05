import type { Column, SheetSpec } from "@/io/types";
import { formatTaxInvoiceNo, STATUS_LABEL, TERMS, type DocKind } from "../lib";
import type { DocumentList } from "../server/queries";
import type { CombinedStatement, Statement } from "../server/statement";

const col = (header: string, type: Column["type"], width = 16): Column => ({ header, type, width });

export function documentSheet(kind: DocKind, rows: DocumentList["rows"], today: string, conditions: string): SheetSpec {
  const t = TERMS[kind];
  const sum = (f: (r: DocumentList["rows"][number]) => bigint) => rows.reduce((s, r) => s + f(r), 0n);
  return {
    title: `${t.title} 목록`, subtitle: [`${today} 기준 · 용진솔루션`, `조건: ${conditions || "전체"}`],
    columns: [col("일자", "date", 12), col("전표번호", "text", 14), col("세금계산서 승인번호", "text", 28), col(t.party, "text", 26), col("품목", "text", 40), col("공급가", "money"), col("부가세", "money", 14), col("합계(VAT 포함)", "money"),
      col(`${t.pay}액`, "money"), col("잔액", "money"), col(`${t.pay} 횟수`, "number", 10), col("상태", "text", 8), col("만기", "date", 12)],
    rows: rows.map((r) => [r.docDate, r.docNo, formatTaxInvoiceNo(r.taxInvoiceNo), r.partner, r.item, r.supply, r.vat, r.total, r.paid, r.balance, r.payCount, STATUS_LABEL[r.status], r.dueDate]),
    footer: ["", "합계", "", "", `${rows.length}건`, sum((r) => r.supply), sum((r) => r.vat), sum((r) => r.total), sum((r) => r.paid), sum((r) => r.balance), null, "", ""],
  };
}

export function statementSheet(kind: DocKind, partner: { name: string; bizNo: string }, s: Statement, period: string, today: string): SheetSpec {
  const t = TERMS[kind];
  return {
    title: `${t.title} 원장`, subtitle: [`${partner.name} · 사업자번호 ${partner.bizNo}`, `기간: ${period} · ${today} 작성 · 용진솔루션`],
    columns: [col("일자", "date", 12), col("적요", "text", 50), col("공급가", "money"), col("부가세", "money", 14), col(`${t.doc} 합계(VAT 포함)`, "money", 18), col(`${t.pay} (감소)`, "money"), col(`${t.title} 잔액`, "money", 18)],
    rows: [["", "기초 잔액", null, null, null, null, s.opening], ...s.rows.map((r) => [r.date, r.desc, r.supply, r.vat, r.increase || null, r.decrease || null, r.balance])],
    footer: ["", "기말 잔액", s.supply, s.vat, s.increase, s.decrease, s.closing],
  };
}

export const ENTRY_LABEL = { SALES: { DOCUMENT: "매출", PAYMENT: "수금" }, PURCHASE: { DOCUMENT: "매입", PAYMENT: "지급" } } as const;

export function combinedSheet(partner: { name: string; bizNo: string }, s: CombinedStatement, period: string, today: string): SheetSpec {
  return {
    title: "거래처 원장 (미수채권·미지급금)", subtitle: [`${partner.name} · 사업자번호 ${partner.bizNo}`, `기간: ${period} · ${today} 작성 · 용진솔루션`],
    columns: [col("일자", "date", 12), col("구분", "text", 8), col("적요", "text", 46), col("공급가", "money"), col("부가세", "money", 14), col("합계(VAT 포함)", "money"),
      col("수금·지급액", "money"), col("미수채권 잔액", "money", 18), col("미지급금 잔액", "money", 18)],
    rows: [["", "", "기초 잔액", null, null, null, null, s.ar.opening, s.ap.opening],
      ...s.rows.map((r) => [r.date, ENTRY_LABEL[r.kind][r.type], r.desc, r.supply, r.vat, r.increase || null, r.decrease || null, r.arBalance, r.apBalance])],
    footer: ["", "", "기말 잔액", null, null, null, null, s.ar.closing, s.ap.closing],
  };
}
