import { describe, expect, it } from "vitest";
import { buildStatement, mergeStatements, paymentRounds, type LedgerEntry } from "@/modules/ledger/lib";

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

describe("미수채권·미지급금 원장 합치기", () => {
  const e = (type: "DOCUMENT" | "PAYMENT", date: string, amount: bigint, order: string): LedgerEntry => ({ type, date, amount, order, ref: order });
  it("일자순으로 섞고 줄마다 두 잔액을 함께 보여 준다", () => {
    const ar = buildStatement([e("DOCUMENT", "2026-11-01", 100n, "a1"), e("PAYMENT", "2026-11-05", 30n, "a2")]);
    const ap = buildStatement([e("DOCUMENT", "2026-11-01", 50n, "p1"), e("PAYMENT", "2026-11-03", 20n, "p2")]);
    const m = mergeStatements(ar, ap);
    expect(m.rows.map((r) => [r.kind, r.date, r.arBalance, r.apBalance])).toEqual([
      ["SALES", "2026-11-01", 100n, 0n], ["PURCHASE", "2026-11-01", 100n, 50n], ["PURCHASE", "2026-11-03", 100n, 30n], ["SALES", "2026-11-05", 70n, 30n],
    ]);
  });
  it("기간 앞의 잔액을 기초로 이어 받는다", () => {
    const ar = buildStatement([e("DOCUMENT", "2026-10-01", 100n, "a1"), e("PAYMENT", "2026-11-05", 30n, "a2")], "2026-11-01");
    const ap = buildStatement([e("DOCUMENT", "2026-10-02", 40n, "p1")], "2026-11-01");
    expect(mergeStatements(ar, ap).rows.map((r) => [r.arBalance, r.apBalance])).toEqual([[70n, 40n]]);
  });
});
