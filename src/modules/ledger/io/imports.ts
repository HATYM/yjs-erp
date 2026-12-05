import type { ImportIssue, SheetRow, SheetSpec } from "@/io/types";
import { addDays, isDateString } from "@/lib/clock";
import { MAX_AMOUNT, parseWon } from "@/lib/money";
import { allocateOldestFirst, calcTotals, isTaxInvoiceNo, METHOD_LABEL, normalizeTaxInvoiceNo, TAX_LABEL, TERMS, type DocKind, type TaxType, type VatRounding } from "../lib";
import { documentSchema, type DocumentInput } from "../schema";

/**
 * 엑셀 일괄 등록: 양식(SheetSpec)과 줄 검증. DB 를 읽지 않는 순수 함수이며, 필요한 목록은 인자로 받는다.
 * 저장은 server/import.ts 가 한 트랜잭션으로 한다.
 */
export const MAX_IMPORT_ROWS = 1000;

export type PartnerRef = { id: string; name: string; bizNo: string; isSales: boolean; isPurchase: boolean; isActive: boolean; termDays: number };
export type OpenDocRef = { id: string; docNo: string; partnerId: string; docDate: string; balance: bigint };

export const DOC_HEADERS = ["묶음", "전표일", "거래처", "사업자번호", "품목명", "규격", "수량", "단가", "과세구분", "만기", "승인번호", "메모"] as const;
export const DOC_REQUIRED = ["전표일", "거래처", "품목명", "수량", "단가"] as const;
export const payHeaders = (kind: DocKind) => [`${TERMS[kind].pay}일`, "거래처", "사업자번호", `${TERMS[kind].pay}액`, "방법", "전표번호", "메모"] as const;
export const payRequired = (kind: DocKind) => [`${TERMS[kind].pay}일`, "거래처", `${TERMS[kind].pay}액`] as const;

/** 묶음의 첫 줄에서만 읽는 전표 머리 항목 (둘째 줄부터 다른 값을 쓰면 오류) */
const HEAD_ONLY = ["과세구분", "만기", "승인번호", "메모"] as const;
const TAX_BY_LABEL: Record<string, TaxType> = { "": "TAXABLE", 과세: "TAXABLE", 면세: "EXEMPT", 영세: "ZERO", 영세율: "ZERO" };
const METHOD_BY_LABEL: Record<string, keyof typeof METHOD_LABEL> = { "": "TRANSFER", ...Object.fromEntries(Object.entries(METHOD_LABEL).map(([k, v]) => [v, k])) };

/** 2026-12-05, 2026.12.05, 2026/12/5, 20261205 를 YYYY-MM-DD 로 */
export function toDate(text: string): string | null {
  const m = /^(\d{4})[-./]?(\d{1,2})[-./]?(\d{1,2})\.?$/.exec(text.trim());
  if (!m) return null;
  const d = `${m[1]}-${m[2]!.padStart(2, "0")}-${m[3]!.padStart(2, "0")}`;
  return isDateString(d) ? d : null;
}
const digits = (s: string) => s.replace(/\D/g, "");

/** 사업자번호가 있으면 사업자번호로, 없으면 상호(정확히 같은 이름)로 찾는다 */
function findPartner(kind: DocKind, partners: PartnerRef[], name: string, bizNo: string): PartnerRef | string {
  const t = TERMS[kind];
  const no = digits(bizNo);
  const p = no ? partners.find((x) => x.bizNo === no) : partners.find((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase());
  if (!p) return no ? `사업자번호 ${bizNo} 인 거래처가 없습니다. 거래처 원장에서 먼저 등록하세요.` : name ? `'${name}' 거래처가 없습니다. 상호를 정확히 쓰거나 사업자번호를 넣으세요.` : "거래처를 입력하세요.";
  if (!p.isActive) return `${p.name}은(는) 사용 중지된 거래처입니다.`;
  if (!(kind === "SALES" ? p.isSales : p.isPurchase)) return `${p.name}은(는) ${t.party}가 아닙니다. 거래처 원장에서 유형을 확인하세요.`;
  return p;
}

export type DocumentDraft = { rows: number[]; partner: string; input: DocumentInput; supply: bigint; vat: bigint; total: bigint };

export function parseDocumentRows(kind: DocKind, rows: SheetRow[], ctx: { partners: PartnerRef[]; today: string; rounding: VatRounding; takenTaxInvoiceNos: Set<string> }) {
  const issues: ImportIssue[] = [];
  const issue = (row: number, column: string, message: string) => issues.push({ row, column, message });
  type Line = { row: number; itemName: string; spec: string; quantity: number; unitPrice: string };
  const groups = new Map<string, { first: SheetRow; head: { docDate: string; partner: PartnerRef; dueDate: string; taxType: TaxType; taxInvoiceNo: string; memo: string } | null; lines: Line[] }>();

  for (const r of rows) {
    const v = r.values;
    const g = (k: (typeof DOC_HEADERS)[number]) => v[k] ?? "";
    const key = g("묶음") ? `g:${g("묶음")}` : `r:${r.row}`;
    let group = groups.get(key);
    const docDate = toDate(g("전표일"));
    const partner = findPartner(kind, ctx.partners, g("거래처"), g("사업자번호"));
    if (!group) {
      let head = null;
      if (!docDate) issue(r.row, "전표일", g("전표일") ? `전표일 '${g("전표일")}' 을(를) 날짜로 읽지 못했습니다. 2026-12-05 처럼 쓰세요.` : "전표일을 입력하세요.");
      else if (docDate > ctx.today) issue(r.row, "전표일", "전표일은 오늘 이후로 정할 수 없습니다.");
      if (typeof partner === "string") issue(r.row, "거래처", partner);
      const taxType = TAX_BY_LABEL[g("과세구분")];
      if (!taxType) issue(r.row, "과세구분", `과세구분은 ${Object.values(TAX_LABEL).join("·")} 중 하나로 쓰세요(비우면 과세).`);
      const due = g("만기") ? toDate(g("만기")) : null;
      if (g("만기") && !due) issue(r.row, "만기", `만기 '${g("만기")}' 을(를) 날짜로 읽지 못했습니다.`);
      const taxInvoiceNo = normalizeTaxInvoiceNo(g("승인번호"));
      if (!isTaxInvoiceNo(taxInvoiceNo)) issue(r.row, "승인번호", "승인번호는 숫자 24자리입니다(예: 20261205-41000000-12345678).");
      else if (taxInvoiceNo && ctx.takenTaxInvoiceNos.has(taxInvoiceNo)) issue(r.row, "승인번호", "이미 다른 전표에 등록된 승인번호입니다.");
      if (docDate && typeof partner !== "string" && taxType && (!g("만기") || due) && isTaxInvoiceNo(taxInvoiceNo))
        head = { docDate, partner, dueDate: due ?? addDays(docDate, partner.termDays), taxType, taxInvoiceNo, memo: g("메모") };
      if (taxInvoiceNo && isTaxInvoiceNo(taxInvoiceNo)) ctx.takenTaxInvoiceNos.add(taxInvoiceNo);
      group = { first: r, head, lines: [] };
      groups.set(key, group);
    } else {
      if (group.head && ((docDate && docDate !== group.head.docDate) || (typeof partner !== "string" && partner.id !== group.head.partner.id)))
        issue(r.row, "묶음", `같은 묶음(${g("묶음")})의 줄은 전표일과 거래처가 첫 줄(${group.first.row}행)과 같아야 합니다.`);
      for (const k of HEAD_ONLY) {
        const first = group.first.values[k] ?? "";
        if (g(k) && g(k) !== first) issue(r.row, k, `${k}은(는) 전표 하나에 하나입니다. 같은 묶음의 첫 줄(${group.first.row}행)에만 쓰세요.`);
      }
    }
    const quantity = digits(g("수량")) === g("수량").replace(/[,\s]/g, "") ? Number(digits(g("수량"))) : NaN;
    const price = parseWon(g("단가"));
    if (!g("품목명")) issue(r.row, "품목명", "품목명을 입력하세요.");
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1_000_000) issue(r.row, "수량", "수량은 1 이상의 정수로 입력하세요.");
    if (price === null || price < 1n || price > MAX_AMOUNT) issue(r.row, "단가", "단가는 1원 이상의 정수로 입력하세요(쉼표 가능).");
    group.lines.push({ row: r.row, itemName: g("품목명"), spec: g("규격"), quantity, unitPrice: price?.toString() ?? "" });
  }

  const drafts: DocumentDraft[] = [];
  for (const { first, head, lines } of groups.values()) {
    if (!head) continue;
    const parsed = documentSchema.safeParse({
      kind, partnerId: head.partner.id, docDate: head.docDate, dueDate: head.dueDate, taxType: head.taxType, memo: head.memo, taxInvoiceNo: head.taxInvoiceNo,
      lines: lines.map(({ itemName, spec, quantity, unitPrice }) => ({ itemName, spec, quantity, unitPrice })),
    });
    if (!parsed.success) {
      for (const i of parsed.error.issues) {
        const line = i.path[0] === "lines" && typeof i.path[1] === "number" ? lines[i.path[1]] : undefined;
        if (!issues.some((x) => x.row === (line?.row ?? first.row))) issue(line?.row ?? first.row, String(i.path.at(-1) ?? ""), i.path.includes("dueDate") ? "만기는 전표일과 같거나 이후여야 합니다." : i.message);
      }
      continue;
    }
    const totals = calcTotals(parsed.data.lines, parsed.data.taxType, ctx.rounding);
    drafts.push({ rows: lines.map((l) => l.row), partner: head.partner.name, input: parsed.data, supply: totals.supply, vat: totals.vat, total: totals.total });
  }
  issues.sort((a, b) => a.row - b.row);
  return { drafts: issues.length ? [] : drafts, count: drafts.length, issues };
}

export type PaymentDraft = { row: number; partner: string; partnerId: string; payDate: string; method: keyof typeof METHOD_LABEL; memo: string; amount: bigint; allocations: { documentId: string; docNo: string; amount: bigint }[] };

/** 수금·지급 줄 검증. 파일 위쪽 줄부터 잔액을 줄여 가며 나눈다(전표번호가 없으면 만기가 빠른 전표부터) */
export function parsePaymentRows(kind: DocKind, rows: SheetRow[], ctx: { partners: PartnerRef[]; openDocs: OpenDocRef[]; today: string }) {
  const t = TERMS[kind];
  const [dateH, , , amountH] = payHeaders(kind);
  const issues: ImportIssue[] = [];
  const issue = (row: number, column: string, message: string) => issues.push({ row, column, message });
  const left = new Map(ctx.openDocs.map((d) => [d.id, d.balance]));
  const drafts: PaymentDraft[] = [];

  for (const r of rows) {
    const g = (k: string) => r.values[k] ?? "";
    const before = issues.length;
    const payDate = toDate(g(dateH));
    if (!payDate) issue(r.row, dateH, g(dateH) ? `${dateH} '${g(dateH)}' 을(를) 날짜로 읽지 못했습니다. 2026-12-05 처럼 쓰세요.` : `${dateH}을 입력하세요.`);
    else if (payDate > ctx.today) issue(r.row, dateH, `${dateH}은 오늘 이후로 정할 수 없습니다.`);
    const partner = findPartner(kind, ctx.partners, g("거래처"), g("사업자번호"));
    if (typeof partner === "string") issue(r.row, "거래처", partner);
    const amount = parseWon(g(amountH));
    if (amount === null || amount < 1n || amount > MAX_AMOUNT) issue(r.row, amountH, `${amountH}은 1원 이상의 정수로 입력하세요(쉼표 가능).`);
    const method = METHOD_BY_LABEL[g("방법")];
    if (!method) issue(r.row, "방법", `방법은 ${Object.values(METHOD_LABEL).join("·")} 중 하나로 쓰세요(비우면 계좌이체).`);
    if (issues.length > before || !payDate || typeof partner === "string" || amount === null || !method) continue;

    const mine = ctx.openDocs.filter((d) => d.partnerId === partner.id && (left.get(d.id) ?? 0n) > 0n);
    let allocations: PaymentDraft["allocations"] = [];
    if (g("전표번호")) {
      const doc = ctx.openDocs.find((d) => d.docNo === g("전표번호").trim().toUpperCase());
      if (!doc || doc.partnerId !== partner.id) { issue(r.row, "전표번호", `${g("전표번호")} 은(는) ${partner.name}의 잔액이 남은 ${t.doc} 전표가 아닙니다.`); continue; }
      const bal = left.get(doc.id) ?? 0n;
      if (payDate < doc.docDate) { issue(r.row, dateH, `${dateH}이 ${doc.docNo} 의 전표일 ${doc.docDate}보다 빠릅니다.`); continue; }
      if (amount > bal) { issue(r.row, amountH, `${doc.docNo} 의 남은 잔액 ${bal.toLocaleString("ko-KR")}원보다 큽니다(위쪽 줄 반영).`); continue; }
      allocations = [{ documentId: doc.id, docNo: doc.docNo, amount }];
    } else {
      const usable = mine.filter((d) => d.docDate <= payDate);
      const { rows: split, unallocated } = allocateOldestFirst(amount, usable.map((d) => ({ id: d.id, balance: left.get(d.id) ?? 0n })));
      if (unallocated > 0n) {
        const total = usable.reduce((s, d) => s + (left.get(d.id) ?? 0n), 0n);
        issue(r.row, amountH, `${partner.name}의 ${dateH} 이전 전표 잔액 합계 ${total.toLocaleString("ko-KR")}원보다 큽니다(위쪽 줄 반영).`);
        continue;
      }
      allocations = split.filter((s) => s.amount > 0n).map((s) => ({ documentId: s.id, docNo: usable.find((d) => d.id === s.id)!.docNo, amount: s.amount }));
    }
    for (const a of allocations) left.set(a.documentId, (left.get(a.documentId) ?? 0n) - a.amount);
    drafts.push({ row: r.row, partner: partner.name, partnerId: partner.id, payDate, method, memo: g("메모"), amount, allocations });
  }
  return { drafts: issues.length ? [] : drafts, count: drafts.length, issues };
}

/** 내려받는 입력 양식. 첫 시트에 입력하고, 둘째 시트에 작성 방법과 예시, 셋째 시트에 거래처 목록을 둔다 */
export function templateSheets(type: "documents" | "payments", kind: DocKind, partners: PartnerRef[], today: string): SheetSpec[] {
  const t = TERMS[kind];
  const mine = partners.filter((p) => p.isActive && (kind === "SALES" ? p.isSales : p.isPurchase));
  const text = (header: string, width: number, choices?: readonly string[]) => ({ header, width, type: "text" as const, ...(choices && { choices }) });
  const input: SheetSpec = type === "documents" ? {
    title: `${t.doc} 등록 양식`, subtitle: [`필수: ${DOC_REQUIRED.join(", ")} · 같은 '묶음' 값의 줄은 한 전표(품목 여러 개)가 됩니다 · 작성 방법은 둘째 시트`],
    columns: [text("묶음", 8), { header: "전표일", width: 12, type: "date" }, text("거래처", 24), text("사업자번호", 14), text("품목명", 30), text("규격", 20),
      { header: "수량", width: 8, type: "number" }, { header: "단가", width: 14, type: "money" }, text("과세구분", 10, Object.values(TAX_LABEL)),
      { header: "만기", width: 12, type: "date" }, text("승인번호", 28), text("메모", 24)],
    rows: [], blankRows: 200,
  } : {
    title: `${t.pay} 등록 양식`, subtitle: [`필수: ${payRequired(kind).join(", ")} · 전표번호를 비우면 만기가 빠른 전표부터 자동으로 나눕니다 · 작성 방법은 둘째 시트`],
    columns: [{ header: `${t.pay}일`, width: 12, type: "date" }, text("거래처", 24), text("사업자번호", 14), { header: `${t.pay}액`, width: 14, type: "money" },
      text("방법", 10, Object.values(METHOD_LABEL)), text("전표번호", 14), text("메모", 24)],
    rows: [], blankRows: 200,
  };
  const ex = mine[0]?.name ?? "거래처 상호";
  const guide: SheetSpec = {
    title: "작성 방법", subtitle: [`${today} 기준 · 용진솔루션 통합 업무 시스템`],
    columns: [text("항목", 14), text("설명", 90)],
    rows: (type === "documents" ? [
      ["묶음", "비우면 한 줄이 전표 하나. 같은 값(예: 1)을 넣은 줄들은 품목 여러 개짜리 전표 하나가 됩니다. 과세구분·만기·승인번호·메모는 묶음의 첫 줄에만 쓰세요."],
      ["전표일", "2026-12-05 처럼 입력. 오늘 이후 날짜는 안 됩니다."],
      ["거래처", `상호를 정확히(셋째 시트 참고). 사업자번호를 넣으면 사업자번호로 찾습니다. ${t.party}여야 합니다.`],
      ["수량·단가", "정수. 단가는 공급가(부가세 제외)이며 쉼표를 써도 됩니다."],
      ["과세구분", "과세·면세·영세율. 비우면 과세(부가세 10%, 회사 설정대로 절사/반올림)."],
      ["만기", "비우면 전표일 + 거래처 결제조건(일)."],
      ["승인번호", "전자세금계산서 승인번호 24자리(하이픈 가능). 같은 구분에서 이미 쓴 번호는 안 됩니다."],
      ["예시", `묶음 1 | ${today} | ${ex} | | 스토리지 | 2TB | 2 | 1,000,000 | 과세 | | | 1차 납품`],
      ["예시", `묶음 1 | ${today} | ${ex} | | 설치비 | | 1 | 300,000 | 과세 | | |  → 위 줄과 합쳐 전표 1건`],
    ] : [
      [`${t.pay}일`, "2026-12-05 처럼 입력. 오늘 이후 날짜는 안 됩니다."],
      ["거래처", "상호를 정확히(셋째 시트 참고). 사업자번호를 넣으면 사업자번호로 찾습니다."],
      [`${t.pay}액`, "정수, 쉼표 가능. 잔액보다 크면 등록되지 않습니다."],
      ["방법", `${Object.values(METHOD_LABEL).join("·")}. 비우면 계좌이체.`],
      ["전표번호", `넣으면 그 전표에만 넣습니다. 비우면 ${t.pay}일 이전 전표 중 만기가 빠른 것부터 나눕니다.`],
      ["순서", "파일 위쪽 줄부터 차례로 잔액에서 뺍니다."],
      ["예시", `${today} | ${ex} | | 1,100,000 | 계좌이체 | | 11월분`],
    ]).map((r) => r as string[]),
  };
  const list: SheetSpec = {
    title: `${t.party} 목록`, subtitle: [`사용 중인 ${t.party} ${mine.length}곳`],
    columns: [text("상호", 30), text("사업자번호", 16), { header: "결제조건(일)", width: 12, type: "number" }],
    rows: mine.map((p) => [p.name, p.bizNo, p.termDays]),
  };
  return [input, guide, list];
}
