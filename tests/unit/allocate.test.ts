import { describe, expect, it } from "vitest";
import { allocateOldestFirst } from "@/modules/ledger/lib";

const docs = [{ id: "a", balance: 100n }, { id: "b", balance: 50n }, { id: "c", balance: 30n }];
const split = (amount: bigint) => allocateOldestFirst(amount, docs);

describe("수금·지급액을 오래된 전표부터 나누기", () => {
  it("앞 전표 잔액을 다 채운 뒤 다음 전표로 넘어간다", () => {
    expect(split(120n)).toEqual({ rows: [{ id: "a", amount: 100n }, { id: "b", amount: 20n }, { id: "c", amount: 0n }], unallocated: 0n });
  });
  it("잔액 합계와 같으면 모두 완료된다", () => {
    expect(split(180n).rows.map((r) => r.amount)).toEqual([100n, 50n, 30n]);
  });
  it("잔액 합계를 넘는 금액은 남은 금액으로 돌려준다", () => {
    expect(split(200n).unallocated).toBe(20n);
  });
  it("0원과 음수는 아무 전표에도 넣지 않는다", () => {
    expect(split(0n).rows.every((r) => r.amount === 0n)).toBe(true);
    expect(split(-5n)).toEqual({ rows: docs.map((d) => ({ id: d.id, amount: 0n })), unallocated: 0n });
  });
});
