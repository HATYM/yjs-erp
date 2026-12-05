import type { DocKind, DocStatus, LineInput, TaxType, VatRounding } from "./types";

export function lineSupply({ quantity, unitPrice }: LineInput): bigint {
  if (!Number.isSafeInteger(quantity) || quantity < 1) throw new RangeError("수량은 1 이상의 정수여야 합니다.");
  if (unitPrice < 1n) throw new RangeError("단가는 1원 이상이어야 합니다.");
  return BigInt(quantity) * unitPrice;
}

/** 공급가(0 이상)의 10%. 원 미만은 절사 또는 반올림 */
export function calcVat(supply: bigint, taxType: TaxType, rounding: VatRounding = "FLOOR"): bigint {
  if (supply < 0n) throw new RangeError("공급가는 0 이상이어야 합니다.");
  if (taxType !== "TAXABLE") return 0n;
  return (rounding === "ROUND" ? supply + 5n : supply) / 10n;
}

export function calcTotals(lines: LineInput[], taxType: TaxType, rounding: VatRounding = "FLOOR") {
  const supply = lines.reduce((sum, line) => sum + lineSupply(line), 0n);
  const vat = calcVat(supply, taxType, rounding);
  return { supply, vat, total: supply + vat };
}

/** 세금계산서와의 차이를 맞추기 위한 부가세 직접 수정: 매입 과세 전표만 ±10원 */
export const VAT_ADJUST_LIMIT = 10n;
export function isVatOverrideAllowed(kind: DocKind, taxType: TaxType, calculated: bigint, entered: bigint): boolean {
  if (entered === calculated) return true;
  const diff = entered > calculated ? entered - calculated : calculated - entered;
  return kind === "PURCHASE" && taxType === "TAXABLE" && entered >= 0n && diff <= VAT_ADJUST_LIMIT;
}

export const paidAmount = (payments: { amount: bigint; canceled: boolean }[]): bigint =>
  payments.reduce((sum, p) => (p.canceled ? sum : sum + p.amount), 0n);

/** 만기 당일은 연체가 아니다. 날짜는 YYYY-MM-DD */
export function documentStatus(total: bigint, paid: bigint, dueDate: string, today: string): DocStatus {
  if (total - paid === 0n) return "DONE";
  if (dueDate < today) return "OVERDUE";
  return paid > 0n ? "PARTIAL" : "OPEN";
}

/** 결제율(%). 내림이므로 잔액이 남아 있으면 100이 되지 않는다 */
export const paidPercent = (total: bigint, paid: bigint): number =>
  total <= 0n ? 0 : Number((paid * 100n) / total);

export type PaymentProblem = "TOO_SMALL" | "OVER_BALANCE" | "FUTURE" | "BEFORE_DOCUMENT";
export function checkPayment(p: {
  amount: bigint; balance: bigint; payDate: string; docDate: string; today: string;
}): PaymentProblem | null {
  if (p.amount < 1n) return "TOO_SMALL";
  if (p.amount > p.balance) return "OVER_BALANCE";
  if (p.payDate > p.today) return "FUTURE";
  if (p.payDate < p.docDate) return "BEFORE_DOCUMENT";
  return null;
}

/** 빠른 입력 금액. 절반은 올림(1원 잔액도 등록 가능) */
export const quickAmounts = (total: bigint, balance: bigint) => {
  const thirty = (total * 30n) / 100n;
  return { full: balance, half: (balance + 1n) / 2n, thirtyPercent: thirty >= 1n && thirty <= balance ? thirty : null };
};

/** 전자세금계산서 승인번호: 하이픈·공백을 지운 숫자. 비어 있으면 "" */
export const normalizeTaxInvoiceNo = (text: string): string => text.replace(/[\s-]/g, "");
export const isTaxInvoiceNo = (digits: string): boolean => digits === "" || /^\d{24}$/.test(digits);
/** 화면 표시: 8-8-8 자리로 나눈다 */
export const formatTaxInvoiceNo = (digits: string): string =>
  /^\d{24}$/.test(digits) ? `${digits.slice(0, 8)}-${digits.slice(8, 16)}-${digits.slice(16)}` : digits;

export function docNoPrefix(kind: DocKind, docDate: string): string {
  return `${kind === "SALES" ? "S" : "P"}-${docDate.slice(2, 4)}${docDate.slice(5, 7)}-`;
}
export const formatDocNo = (kind: DocKind, docDate: string, seq: number): string =>
  docNoPrefix(kind, docDate) + String(seq).padStart(3, "0");

/**
 * 거래처 단위 수금·지급액을 전표에 나눈다. docs 는 만기 → 전표일 → 전표번호 순으로 정렬해 넘긴다.
 * 오래된 전표부터 잔액만큼 채우고, 남는 금액은 돌려준다(초과분은 등록하지 않는다).
 */
export function allocateOldestFirst<T extends { id: string; balance: bigint }>(amount: bigint, docs: T[]) {
  let left = amount > 0n ? amount : 0n;
  const rows = docs.map((d) => {
    const take = d.balance > 0n ? (left < d.balance ? left : d.balance) : 0n;
    left -= take;
    return { id: d.id, amount: take };
  });
  return { rows, unallocated: left };
}
