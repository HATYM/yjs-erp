import { describe, expect, it, test } from "vitest";
import { formatRfqNo, headerKey, languageOf, lineProblems, parsePastedItems, parseQuantity, rfqDay, splitTsv } from "@/modules/rfq/lib";

describe("붙여넣기", () => {
  it("엑셀 복사 형식(탭·줄바꿈, 따옴표로 감싼 셀 안 줄바꿈)", () => {
    expect(splitTsv('a\tb\r\n"x\ny"\t"say ""hi"""\n')).toEqual([["a", "b"], ["x\ny", 'say "hi"']]);
  });
  it("견적요청서 양식을 머리글째 복사하면 이름으로 열을 맞추고 단가·공급가는 버린다", () => {
    const text = [
      "견 적 요 청 서",
      "",
      "Condition\tP/N\tP/N#2\t제품명\t수량\t단가\t공급가\t비고",
      "",
      "New\t870759-B21\t870795-001\tHPE 900GB SAS HDD\t24\t\t\t급함",
      "Refur\tP04474-B21\t\tHPE 480GB SSD\t10 EA\t",
    ].join("\n");
    const r = parsePastedItems(text);
    expect(r.headerFound).toBe(true);
    expect(r.lines).toEqual([
      { condition: "New", pn: "870759-B21", pn2: "870795-001", itemName: "HPE 900GB SAS HDD", quantity: "24", note: "급함" },
      { condition: "Refur", pn: "P04474-B21", pn2: "", itemName: "HPE 480GB SSD", quantity: "10", note: "" },
    ]);
  });
  it("머리글 순서가 달라도 맞춘다(영어 머리글)", () => {
    const r = parsePastedItems("Description\tQty\tPart Number\nDrive 1.92TB\t6\tX4024A");
    expect(r.lines[0]).toMatchObject({ itemName: "Drive 1.92TB", quantity: "6", pn: "X4024A" });
  });
  it("머리글이 없으면 양식 순서, 한 칸짜리는 제품명", () => {
    expect(parsePastedItems("New\tX4024A\t\tDrive Pack\t6").lines[0]).toMatchObject({ condition: "New", pn: "X4024A", itemName: "Drive Pack", quantity: "6" });
    expect(parsePastedItems("스토리지 증설 1식\n랙 서버").lines.map((l) => l.itemName)).toEqual(["스토리지 증설 1식", "랙 서버"]);
  });
  test.each([["P/N", "pn"], ["P/N#2", "pn2"], ["PN2", "pn2"], ["CDT", "condition"], ["Q'ty", "quantity"], ["공급가", "skip"], ["아무거나", null]])("머리글 %s → %s", (h, k) => expect(headerKey(h)).toBe(k));
});

describe("검사와 번호", () => {
  test.each([["24", 24], ["1,000", 1000], [" 3 ", 3], ["0", null], ["1.5", null], ["", null], ["10EA", null]])("수량 %s", (t, n) => expect(parseQuantity(t)).toBe(n));
  it("제품명·P/N 둘 다 없거나 수량이 틀리면 표시", () => {
    expect(lineProblems({ condition: "", pn: "", pn2: "", itemName: "", quantity: "x", note: "" })).toEqual({ itemName: expect.any(String), quantity: expect.any(String) });
    expect(lineProblems({ condition: "", pn: "X1", pn2: "", itemName: "", quantity: "2", note: "" })).toEqual({});
  });
  it("요청 번호와 언어", () => {
    expect(formatRfqNo(rfqDay("2026-12-18"), 1)).toBe("261218#01");
    expect(formatRfqNo("261218", 123)).toBe("261218#123");
    expect([languageOf("해외"), languageOf("국내"), languageOf("")]).toEqual(["en", "ko", "ko"]);
  });
});
