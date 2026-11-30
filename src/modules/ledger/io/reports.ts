import type { Column, SheetSpec } from "@/io/types";
import { STATUS_LABEL, TERMS, type DocKind } from "../lib";
import type { DocumentList } from "../server/queries";
import type { getStatement } from "../server/statement";

const col = (header: string, type: Column["type"], width = 16): Column => ({ header, type, width });

export function documentSheet(kind: DocKind, rows: DocumentList["rows"], today: string, conditions: string): SheetSpec {
  const t = TERMS[kind];
  const sum = (f: (r: DocumentList["rows"][number]) => bigint) => rows.reduce((s, r) => s + f(r), 0n);
  return {
    title: `${t.title} 목록`, subtitle: [`${today} 기준 · 용진솔루션`, `조건: ${conditions || "전체"}`],
    columns: [col("일자", "date", 12), col("전표번호", "text", 14), col(t.party, "text", 26), col("품목", "text", 40), col("합계(VAT 포함)", "money"),
      col(`${t.pay}액`, "money"), col("잔액", "money"), col(`${t.pay} 횟수`, "number", 10), col("상태", "text", 8), col("만기", "date", 12)],
    rows: rows.map((r) => [r.docDate, r.docNo, r.partner, r.item, r.total, r.paid, r.balance, r.payCount, STATUS_LABEL[r.status], r.dueDate]),
    footer: ["", "합계", "", `${rows.length}건`, sum((r) => r.total), sum((r) => r.paid), sum((r) => r.balance), null, "", ""],
  };
}

export function statementSheet(kind: DocKind, partner: { name: string; bizNo: string }, s: Awaited<ReturnType<typeof getStatement>>, period: string, today: string): SheetSpec {
  const t = TERMS[kind];
  return {
    title: `${t.title} 원장`, subtitle: [`${partner.name} · 사업자번호 ${partner.bizNo}`, `기간: ${period} · ${today} 작성 · 용진솔루션`],
    columns: [col("일자", "date", 12), col("적요", "text", 50), col(`${t.doc} (증가)`, "money"), col(`${t.pay} (감소)`, "money"), col(`${t.title} 잔액`, "money", 18)],
    rows: [["", "기초 잔액", null, null, s.opening], ...s.rows.map((r) => [r.date, r.desc, r.increase || null, r.decrease || null, r.balance])],
    footer: ["", "기말 잔액", s.increase, s.decrease, s.closing],
  };
}
