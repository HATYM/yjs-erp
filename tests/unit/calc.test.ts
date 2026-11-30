import { describe, expect, it, test } from "vitest";
import { calcTotals, calcVat, checkPayment, documentStatus, formatDocNo, isVatOverrideAllowed, lineSupply, paidAmount, paidPercent, quickAmounts } from "@/modules/ledger/lib";
import { addDays, isDateString, todayKst } from "@/lib/clock";
import { formatWon, parseWon } from "@/lib/money";

describe("부가세와 합계", () => {
  test.each([[1n, 0n, 0n], [4n, 0n, 0n], [5n, 0n, 1n], [9n, 0n, 1n], [10n, 1n, 1n], [14n, 1n, 1n], [15n, 1n, 2n], [40_000_000n, 4_000_000n, 4_000_000n]])(
    "공급가 %s → 절사 %s, 반올림 %s", (supply, floor, round) => {
      expect(calcVat(supply, "TAXABLE")).toBe(floor);
      expect(calcVat(supply, "TAXABLE", "ROUND")).toBe(round);
    });
  test.each(["EXEMPT", "ZERO"] as const)("%s 는 부가세 0", (t) => expect(calcVat(12_345n, t, "ROUND")).toBe(0n));
  it("여러 품목의 공급가를 더한 뒤 부가세를 한 번만 계산한다", () => {
    // 줄마다 절사하면 0+0, 합계에서 절사하면 1
    expect(calcTotals([{ quantity: 1, unitPrice: 9n }, { quantity: 1, unitPrice: 9n }], "TAXABLE")).toEqual({ supply: 18n, vat: 1n, total: 19n });
  });
  it("float 안전 범위를 넘어도 정확하다", () => expect(calcTotals([{ quantity: 3, unitPrice: 9_007_199_254_740_993n }], "EXEMPT").total).toBe(27_021_597_764_222_979n));
  test.each([0, -1, 1.5, NaN])("수량 %s 거부", (quantity) => expect(() => lineSupply({ quantity, unitPrice: 1n })).toThrow());
  it("단가 0 거부", () => expect(() => lineSupply({ quantity: 1, unitPrice: 0n })).toThrow());
  it("부가세 직접 수정은 매입 과세 ±10원까지", () => {
    expect(isVatOverrideAllowed("PURCHASE", "TAXABLE", 100n, 110n)).toBe(true);
    expect(isVatOverrideAllowed("PURCHASE", "TAXABLE", 100n, 90n)).toBe(true);
    expect(isVatOverrideAllowed("PURCHASE", "TAXABLE", 100n, 111n)).toBe(false);
    expect(isVatOverrideAllowed("SALES", "TAXABLE", 100n, 101n)).toBe(false);
    expect(isVatOverrideAllowed("PURCHASE", "EXEMPT", 0n, 1n)).toBe(false);
    expect(isVatOverrideAllowed("PURCHASE", "TAXABLE", 1n, -1n)).toBe(false);
  });
});

describe("상태와 결제", () => {
  test.each([
    ["DONE", 100n, 100n, "2026-11-01"], ["OVERDUE", 100n, 50n, "2026-11-29"], ["OVERDUE", 100n, 0n, "2026-11-29"],
    ["PARTIAL", 100n, 1n, "2026-11-30"], ["OPEN", 100n, 0n, "2026-11-30"], ["PARTIAL", 100n, 99n, "2026-12-01"],
  ] as const)("%s (합계 %s, 결제 %s, 만기 %s)", (want, total, paid, due) => expect(documentStatus(total, paid, due, "2026-11-30")).toBe(want));
  it("취소된 결제는 결제액에서 제외", () => expect(paidAmount([{ amount: 10n, canceled: false }, { amount: 5n, canceled: true }])).toBe(10n));
  it("결제율은 내림", () => { expect(paidPercent(1000n, 999n)).toBe(99); expect(paidPercent(1000n, 1000n)).toBe(100); });
  const base = { amount: 1n, balance: 100n, payDate: "2026-11-30", docDate: "2026-11-01", today: "2026-11-30" };
  test.each([
    [null, {}], [null, { amount: 100n }], ["TOO_SMALL", { amount: 0n }], ["TOO_SMALL", { amount: -1n }], ["OVER_BALANCE", { amount: 101n }],
    ["FUTURE", { payDate: "2026-12-01" }], ["BEFORE_DOCUMENT", { payDate: "2026-10-31" }], [null, { payDate: "2026-11-01" }],
  ])("결제 검증 #%# %s", (want, patch) => expect(checkPayment({ ...base, ...patch })).toBe(want));
  it("빠른 입력", () => {
    expect(quickAmounts(100n, 101n).half).toBe(51n);
    expect(quickAmounts(100n, 1n)).toEqual({ full: 1n, half: 1n, thirtyPercent: null });
    expect(quickAmounts(100n, 30n).thirtyPercent).toBe(30n);
  });
  it("전표번호", () => { expect(formatDocNo("SALES", "2026-09-12", 3)).toBe("S-2609-003"); expect(formatDocNo("PURCHASE", "2026-11-01", 1000)).toBe("P-2611-1000"); });
});

describe("날짜와 금액 입력", () => {
  it("한국 시간 자정과 오전 9시 경계", () => {
    expect(todayKst(new Date("2026-11-29T14:59:59Z"))).toBe("2026-11-29");
    expect(todayKst(new Date("2026-11-29T15:00:00Z"))).toBe("2026-11-30");
    expect(todayKst(new Date("2026-11-29T23:59:00Z"))).toBe("2026-11-30"); // 08:59 KST
    expect(todayKst(new Date("2026-11-30T00:00:00Z"))).toBe("2026-11-30"); // 09:00 KST
  });
  it("없는 날짜 거부, 일수 더하기", () => {
    expect(isDateString("2026-02-29")).toBe(false);
    expect(isDateString("2028-02-29")).toBe(true);
    expect(addDays("2026-12-31", 30)).toBe("2027-01-30");
  });
  test.each([["1,000", 1000n], ["1000", 1000n], ["1.5", null], ["", null], ["1e3", null], ["1,00", null], ["-5", -5n]])("금액 입력 %s", (text, want) => expect(parseWon(text)).toBe(want));
  it("쉼표 표시", () => expect(formatWon(97_120_000n)).toBe("97,120,000"));
});
