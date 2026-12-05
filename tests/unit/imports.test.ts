import { describe, expect, it } from "vitest";
import { readSheet, SheetReadError, toXlsx } from "@/io/xlsx";
import { DOC_REQUIRED, parseDocumentRows, parsePaymentRows, payRequired, templateSheets, toDate, type PartnerRef } from "@/modules/ledger/io/imports";

const today = "2026-12-05";
const B1 = "00000000-0000-4000-8000-0000000000b1", A1 = "00000000-0000-4000-8000-0000000000a1", X1 = "00000000-0000-4000-8000-0000000000f1";
const partners: PartnerRef[] = [
  { id: B1, name: "한빛정보통신(주)", bizNo: "2018110001", isSales: true, isPurchase: false, isActive: true, termDays: 30 },
  { id: A1, name: "대한스토리지(주)", bizNo: "2148100001", isSales: false, isPurchase: true, isActive: true, termDays: 0 },
  { id: X1, name: "중지상사", bizNo: "1111111111", isSales: true, isPurchase: true, isActive: false, termDays: 0 },
];
const row = (n: number, values: Record<string, string>) => ({ row: n, values });
const docCtx = () => ({ partners, today, rounding: "FLOOR" as const, takenTaxInvoiceNos: new Set<string>() });

describe("엑셀 날짜 읽기", () => {
  it.each([["2026-12-05", "2026-12-05"], ["2026.12.5", "2026-12-05"], ["2026/1/9", "2026-01-09"], ["20261205", "2026-12-05"], ["2026-02-30", null], ["12/05", null]])("%s", (a, b) => {
    expect(toDate(a)).toBe(b);
  });
});

describe("매출·매입 전표 줄 검증", () => {
  it("묶음이 같은 줄은 전표 하나, 비우면 줄마다 전표. 만기는 결제조건으로 채운다", () => {
    const r = parseDocumentRows("SALES", [
      row(4, { 묶음: "1", 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "스토리지", 수량: "2", 단가: "1,000,000" }),
      row(5, { 묶음: "1", 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "설치비", 수량: "1", 단가: "300000" }),
      row(6, { 전표일: "2026.12.2", 사업자번호: "201-81-10001", 품목명: "유지보수", 수량: "1", 단가: "100", 과세구분: "면세", 만기: "2026-12-31", 승인번호: "20261202-41000000-12345678" }),
    ], docCtx());
    expect(r.issues).toEqual([]);
    expect(r.count).toBe(2);
    expect(r.drafts[0]).toMatchObject({ rows: [4, 5], partner: "한빛정보통신(주)", supply: 2_300_000n, vat: 230_000n, total: 2_530_000n });
    expect(r.drafts[0]!.input).toMatchObject({ partnerId: B1, docDate: "2026-12-01", dueDate: "2026-12-31", taxType: "TAXABLE" });
    expect(r.drafts[1]!.input).toMatchObject({ dueDate: "2026-12-31", taxType: "EXEMPT", taxInvoiceNo: "202612024100000012345678" });
    expect(r.drafts[1]!.total).toBe(100n);
  });

  it("잘못된 줄은 행·항목·이유를 모두 알려 주고, 하나라도 있으면 저장할 전표를 돌려주지 않는다", () => {
    const taken = new Set(["202612024100000012345678"]);
    const r = parseDocumentRows("SALES", [
      row(4, { 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "정상", 수량: "1", 단가: "1000" }),
      row(5, { 전표일: "2026-13-01", 거래처: "없는회사", 품목명: "", 수량: "1.5", 단가: "-1" }),
      row(6, { 전표일: "2026-12-06", 거래처: "대한스토리지(주)", 품목명: "a", 수량: "1", 단가: "1" }),
      row(7, { 전표일: "2026-12-01", 거래처: "중지상사", 품목명: "a", 수량: "1", 단가: "1", 과세구분: "기타" }),
      row(8, { 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "a", 수량: "1", 단가: "1", 승인번호: "20261202-41000000-12345678" }),
      row(9, { 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "a", 수량: "1", 단가: "1", 만기: "2026-11-01" }),
    ], { ...docCtx(), takenTaxInvoiceNos: taken });
    expect(r.drafts).toEqual([]);
    const at = (n: number) => r.issues.filter((i) => i.row === n).map((i) => i.column);
    expect(at(4)).toEqual([]);
    expect(at(5)).toEqual(expect.arrayContaining(["전표일", "거래처", "품목명", "수량", "단가"]));
    expect(at(6)).toEqual(expect.arrayContaining(["전표일", "거래처"]));
    expect(r.issues.find((i) => i.row === 6 && i.column === "거래처")!.message).toContain("매출처가 아닙니다");
    expect(at(7)).toEqual(expect.arrayContaining(["거래처", "과세구분"]));
    expect(r.issues.find((i) => i.row === 8)!.message).toContain("이미 다른 전표");
    expect(r.issues.find((i) => i.row === 9)!.message).toContain("만기는 전표일과 같거나 이후");
  });

  it("같은 묶음인데 거래처나 전표일이 다르거나 둘째 줄에 승인번호를 쓰면 알려 준다. 파일 안의 승인번호 중복도 막는다", () => {
    const no = "202612024100000012345678";
    const r = parseDocumentRows("SALES", [
      row(4, { 묶음: "A", 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "a", 수량: "1", 단가: "1", 승인번호: no }),
      row(5, { 묶음: "A", 전표일: "2026-12-02", 거래처: "한빛정보통신(주)", 품목명: "b", 수량: "1", 단가: "1", 승인번호: "20261202-41000000-00000002" }),
      row(6, { 전표일: "2026-12-01", 거래처: "한빛정보통신(주)", 품목명: "c", 수량: "1", 단가: "1", 승인번호: no }),
    ], docCtx());
    expect(r.issues.map((i) => [i.row, i.column])).toEqual([[5, "묶음"], [5, "승인번호"], [6, "승인번호"]]);
  });
});

describe("수금·지급 줄 검증", () => {
  const openDocs = [
    { id: "s1", docNo: "S-2611-001", partnerId: B1, docDate: "2026-11-01", balance: 1000n },
    { id: "s2", docNo: "S-2611-002", partnerId: B1, docDate: "2026-11-20", balance: 500n },
    { id: "s3", docNo: "S-2612-001", partnerId: B1, docDate: "2026-12-04", balance: 700n },
  ];
  it("전표번호가 없으면 결제일 이전 전표에 만기 순으로, 있으면 그 전표에. 위쪽 줄이 쓴 잔액을 반영한다", () => {
    const r = parsePaymentRows("SALES", [
      row(4, { 수금일: "2026-12-01", 거래처: "한빛정보통신(주)", 수금액: "1,200", 메모: "11월분" }),
      row(5, { 수금일: "2026-12-05", 거래처: "한빛정보통신(주)", 수금액: "700", 방법: "현금", 전표번호: "s-2612-001" }),
      row(6, { 수금일: "2026-12-05", 사업자번호: "2018110001", 수금액: "300" }),
    ], { partners, openDocs, today });
    expect(r.issues).toEqual([]);
    expect(r.drafts.map((d) => [d.row, d.method, d.allocations.map((a) => [a.docNo, a.amount])])).toEqual([
      [4, "TRANSFER", [["S-2611-001", 1000n], ["S-2611-002", 200n]]],
      [5, "CASH", [["S-2612-001", 700n]]],
      [6, "TRANSFER", [["S-2611-002", 300n]]],
    ]);
  });
  it("잔액보다 크거나, 결제일 이후 전표만 남았거나, 다른 거래처 전표면 막는다", () => {
    const r = parsePaymentRows("SALES", [
      row(4, { 수금일: "2026-12-01", 거래처: "한빛정보통신(주)", 수금액: "1,501" }),
      row(5, { 수금일: "2026-11-02", 거래처: "한빛정보통신(주)", 수금액: "1", 전표번호: "S-2612-001" }),
      row(6, { 수금일: "2026-12-05", 거래처: "한빛정보통신(주)", 수금액: "701", 전표번호: "S-2612-001" }),
      row(7, { 수금일: "2026-12-05", 거래처: "한빛정보통신(주)", 수금액: "1", 전표번호: "S-9999-001" }),
      row(8, { 수금일: "2026-12-06", 거래처: "한빛정보통신(주)", 수금액: "0", 방법: "수표" }),
    ], { partners, openDocs, today });
    expect(r.drafts).toEqual([]);
    expect(r.issues.map((i) => [i.row, i.column])).toEqual([[4, "수금액"], [5, "수금일"], [6, "수금액"], [7, "전표번호"], [8, "수금일"], [8, "수금액"], [8, "방법"]]);
  });
});

describe("양식 내려받기와 다시 읽기", () => {
  it("내려받은 양식에 입력한 줄을 머리글 이름으로 읽는다(빈 줄은 건너뜀)", async () => {
    for (const [type, kind, required] of [["documents", "SALES", DOC_REQUIRED], ["payments", "PURCHASE", payRequired("PURCHASE")]] as const) {
      const [input, guide, list] = templateSheets(type, kind, partners, today);
      expect(list!.rows.length).toBe(kind === "SALES" ? 1 : 1);
      expect(guide!.rows.length).toBeGreaterThan(3);
      const header = input!.columns.map((c) => c.header);
      const filled = { ...input!, blankRows: 0, rows: [header.map((h) => (h === "거래처" ? partners[0]!.name : h.endsWith("일") || h === "전표일" ? new Date(Date.UTC(2026, 11, 1)) : h === "수량" ? 2 : ["단가", "지급액"].includes(h) ? 1000n : "")), header.map(() => "")] } as typeof input;
      const bytes = await toXlsx([filled!, guide!, list!]);
      const rows = await readSheet(bytes, required, 10);
      expect(rows).toHaveLength(1);
      expect(rows[0]!.values.거래처).toBe(partners[0]!.name);
      expect(rows[0]!.values[kind === "SALES" ? "전표일" : "지급일"]).toBe("2026-12-01");
    }
  });
  it("머리글이 없거나 엑셀이 아니거나 줄이 너무 많으면 이유를 알려 준다", async () => {
    await expect(readSheet(new TextEncoder().encode("hello"), DOC_REQUIRED, 10)).rejects.toThrow(SheetReadError);
    const [guide] = templateSheets("documents", "SALES", partners, today).slice(1);
    await expect(readSheet(await toXlsx(guide!), DOC_REQUIRED, 10)).rejects.toThrow(/머리글/);
    const [input] = templateSheets("payments", "SALES", partners, today);
    const many = { ...input!, blankRows: 0, rows: Array.from({ length: 3 }, () => ["2026-12-01", "x", "", 1n, "", "", ""]) };
    await expect(readSheet(await toXlsx(many), payRequired("SALES"), 2)).rejects.toThrow(/2줄까지/);
  });
});
