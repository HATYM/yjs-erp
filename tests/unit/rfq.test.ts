import { describe, expect, it, test } from "vitest";
import { formatRfqNo, greetingName, headerKey, lineProblems, normalizeCondition, parsePastedVendors, rfqFileName, rfqSubject, titlePrefix, titleTemplate, conditionSet, parsePastedItems, parseQuantity, rfqDay, splitTsv } from "@/modules/rfq/lib";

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
  it("요청 번호", () => {
    expect(formatRfqNo(rfqDay("2026-12-18"), 1)).toBe("261218#01");
    expect(formatRfqNo("261218", 123)).toBe("261218#123");
  });
});

describe("Condition·제목·인사말·업체 붙여넣기", () => {
  test.each([["new", "New"], ["BULK", "Bulk"], ["Refurbished", "Refur"], ["리퍼", "Refur"], ["Renewed", "Renew"], ["Used", "Used"], ["", ""],
    ["refur, new", "New, Refur"], ["Renew/Bulk/new", "New, Bulk, Renew"], ["New, New", "New"], ["Used, refur", "Refur, Used"]])("Condition %s → %s", (a, b) => expect(normalizeCondition(a)).toBe(b));
  it("붙여넣기에서도 Condition 을 맞춘다", () => expect(parsePastedItems("Condition\tP/N\t수량\nrefurbished\tX1\t2").lines[0]!.condition).toBe("Refur"));
  it("제목 앞머리·메일 제목·파일 이름", () => {
    expect(titlePrefix("용진솔루션")).toBe("[견적요청_용진솔루션] ");
    expect(titlePrefix("주식회사 용진솔루션")).toBe("[견적요청_용진솔루션] ");
    expect(titleTemplate("용진솔루션")).toBe("[견적요청_용진솔루션] 제조사_OOO");
    expect(conditionSet("refur, new")).toEqual(new Set(["New", "Refur"]));
    expect(rfqSubject("261218#01", "[견적요청_용진솔루션] HPE 900GB HDD")).toBe("[견적요청_용진솔루션] HPE 900GB HDD (261218#01)");
    expect(rfqSubject("261218#01", "HPE")).toBe("[견적요청] HPE (261218#01)");
    expect(rfqFileName("261218#01", "[견적요청_용진솔루션] HPE/HDD")).toBe("[견적요청_용진솔루션] HPE_HDD 261218#01");
  });
  test.each([
    [{ name: "가업체", contact: "홍길동", title: "팀장" }, "가업체 홍길동 팀장님"],
    [{ name: "가업체", contact: "홍길동", title: "님" }, "가업체 홍길동 님"],
    [{ name: "가업체", contact: "홍길동", title: "" }, "가업체 홍길동 님"],
    [{ name: "가업체", contact: "", title: "" }, "가업체 담당자님"],
  ])("인사말 %#", (v, want) => expect(greetingName(v)).toBe(want));
  it("업체 표: 머리글 있음·없음, 구분·이메일 오류 줄은 따로", () => {
    const r = parsePastedVendors("구분\t업체\t담당자\t직함\t이메일\n국내\t가업체\t홍길동\t팀장\ta@example.test\n해외\t나업체\t\t\tb@example.test\n기타\t다업체\t\t\tc@example.test\n국내\t라업체\t\t\t잘못된주소");
    expect(r.vendors).toEqual([
      { sourcing: "국내", name: "가업체", contact: "홍길동", title: "팀장", email: "a@example.test" },
      { sourcing: "해외", name: "나업체", contact: "", title: "", email: "b@example.test" },
    ]);
    expect(r.errors).toEqual([expect.stringContaining("4번째 줄: 구분은 국내 또는 해외"), expect.stringContaining("5번째 줄: 라업체의 이메일")]);
    expect(parsePastedVendors("국내\t가업체\t홍길동\t님\ta@example.test").vendors[0]).toMatchObject({ name: "가업체", title: "님" });
  });
  it("업체 표: 국내·해외 제목 줄 아래 '선택' 열이 있는 표", () => {
    const r = parsePastedVendors("국내\n선택\t업체\t담당자\t직함\t이메일\n체크박스\t가업체\t홍길동\t님\ta@example.test\n체크박스\t나업체\t\u3000\t\u3000\tb@example.test\n\n해외\n체크박스\t다업체\t김철수\t대표\tc@example.test");
    expect(r.errors).toEqual([]);
    expect(r.vendors.map((v) => [v.sourcing, v.name, v.contact, v.title, v.email])).toEqual([
      ["국내", "가업체", "홍길동", "님", "a@example.test"], ["국내", "나업체", "", "", "b@example.test"], ["해외", "다업체", "김철수", "대표", "c@example.test"]]);
    expect(parsePastedVendors("국내\n가업체\t홍\t님\ta@example.test\n해외\n다업체\t\t\tc@example.test").vendors.map((v) => v.sourcing + v.name)).toEqual(["국내가업체", "해외다업체"]);
  });
});
