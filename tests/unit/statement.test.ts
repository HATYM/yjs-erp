import { expect, it } from "vitest";
import { buildStatement, paymentRounds, type LedgerEntry } from "@/modules/ledger/lib";

const e = (type: LedgerEntry["type"], date: string, amount: bigint, order = "1"): LedgerEntry => ({ type, date, amount, order, ref: date });
const entries = [
  e("PAYMENT", "2026-10-10", 30n), e("DOCUMENT", "2026-10-10", 100n, "2"), e("DOCUMENT", "2026-11-01", 50n), e("PAYMENT", "2026-12-01", 20n),
];

it("같은 날짜면 전표가 먼저, 누적 잔액", () => {
  const s = buildStatement(entries);
  expect(s.rows.map((r) => [r.type, r.balance])).toEqual([["DOCUMENT", 100n], ["PAYMENT", 70n], ["DOCUMENT", 120n], ["PAYMENT", 100n]]);
  expect(s).toMatchObject({ opening: 0n, increase: 150n, decrease: 50n, closing: 100n });
});
it("기간 조회: 기초 + 증가 − 감소 = 기말", () => {
  const s = buildStatement(entries, "2026-11-01", "2026-11-30");
  expect(s).toMatchObject({ opening: 70n, increase: 50n, decrease: 0n, closing: 120n });
});
it("기간 안에 거래가 없으면 기초 = 기말", () =>
  expect(buildStatement(entries, "2027-01-01")).toMatchObject({ opening: 100n, closing: 100n, rows: [] }));
it("취소된 회차는 잔액을 줄이지 않는다", () =>
  expect(paymentRounds(100n, [{ amount: 30n, canceled: false }, { amount: 50n, canceled: true }, { amount: 20n, canceled: false }]).map((r) => [r.round, r.balance]))
    .toEqual([[1, 70n], [null, 70n], [2, 50n]]));
