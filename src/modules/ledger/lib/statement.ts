/** 거래처 원장: 전표(증가)와 결제(감소)를 일자순으로 놓고 누적 잔액을 계산한다. */
export type LedgerEntry = {
  type: "DOCUMENT" | "PAYMENT";
  date: string;
  amount: bigint;
  /** 같은 날·같은 유형 안의 고정 순서 (등록 시각 + id 등) */
  order: string;
  ref: string;
};
export type LedgerRow<T extends LedgerEntry = LedgerEntry> = T & { increase: bigint; decrease: bigint; balance: bigint };

const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

export function buildStatement<T extends LedgerEntry>(entries: T[], from?: string, to?: string) {
  const sorted = [...entries].sort(
    (a, b) =>
      compare(a.date, b.date) ||
      Number(a.type === "PAYMENT") - Number(b.type === "PAYMENT") ||
      compare(a.order, b.order),
  );
  let balance = 0n, opening = 0n, increase = 0n, decrease = 0n;
  const rows: LedgerRow<T>[] = [];
  for (const entry of sorted) {
    if (to && entry.date > to) break;
    const inc = entry.type === "DOCUMENT" ? entry.amount : 0n;
    const dec = entry.type === "PAYMENT" ? entry.amount : 0n;
    balance += inc - dec;
    if (from && entry.date < from) {
      opening = balance;
      continue;
    }
    increase += inc;
    decrease += dec;
    rows.push({ ...entry, increase: inc, decrease: dec, balance });
  }
  return { opening, rows, increase, decrease, closing: balance };
}

/** 전표 상세의 회차별 잔액 (취소 건은 잔액에 영향 없음) */
export function paymentRounds<T extends { amount: bigint; canceled: boolean }>(total: bigint, payments: T[]) {
  let balance = total, round = 0;
  return payments.map((p) => {
    if (!p.canceled) { balance -= p.amount; round += 1; }
    return { ...p, round: p.canceled ? null : round, balance };
  });
}

type Statement<T extends LedgerEntry> = ReturnType<typeof buildStatement<T>>;

/**
 * 미수채권 원장과 미지급금 원장을 한 표로 합친다. 일자순, 같은 날은 전표가 결제보다 먼저, 그다음 매출 쪽이 먼저.
 * 각 줄에는 그 시점의 미수채권 잔액과 미지급금 잔액을 함께 둔다.
 */
export function mergeStatements<T extends LedgerEntry>(ar: Statement<T>, ap: Statement<T>) {
  const tagged = [
    ...ar.rows.map((r) => ({ ...r, kind: "SALES" as const })),
    ...ap.rows.map((r) => ({ ...r, kind: "PURCHASE" as const })),
  ].sort((a, b) =>
    compare(a.date, b.date) ||
    Number(a.type === "PAYMENT") - Number(b.type === "PAYMENT") ||
    Number(a.kind === "PURCHASE") - Number(b.kind === "PURCHASE") ||
    compare(a.order, b.order));
  let arBalance = ar.opening, apBalance = ap.opening;
  const rows = tagged.map((r) => {
    if (r.kind === "SALES") arBalance = r.balance; else apBalance = r.balance;
    return { ...r, arBalance, apBalance };
  });
  return { ar, ap, rows };
}
