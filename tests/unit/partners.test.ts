import { expect, it, test } from "vitest";
import ExcelJS from "exceljs";
import { formatBizNo, hasValidCheckDigit, normalizeBizNo } from "@/modules/partners/lib";
import { createPartnerSchema } from "@/modules/partners/schema";
import { toXlsx } from "@/io/xlsx";

test.each([["123-45-67890", "1234567890"], [" 123 45 67890 ", "1234567890"], ["123456789", null], ["12345678901", null], ["12a-45-67890", null], ["", null]])("사업자번호 %s → %s", (a, b) => expect(normalizeBizNo(a)).toBe(b));
it("표시 형식과 검증번호", () => {
  expect(formatBizNo("2148100001")).toBe("214-81-00001");
  // 앞 9자리가 같을 때 맞는 검증번호는 정확히 하나
  expect([..."0123456789"].filter((d) => hasValidCheckDigit(`123456789${d}`))).toEqual(["1"]);
  expect(hasValidCheckDigit("2148100001")).toBe(false);
});
const ok = { name: "가", bizNo: "123-45-67891", ceo: "", contact: "", phone: "", email: "", address: "", memo: "", isSales: true, isPurchase: false, isActive: true, termDays: 0 };
test.each([[{}, true], [{ isSales: false }, false], [{ email: "x" }, false], [{ email: "a@b.kr" }, true], [{ termDays: -1 }, false], [{ termDays: NaN }, false], [{ termDays: 1.5 }, false], [{ name: " " }, false]])("거래처 검증 #%#", (patch, want) =>
  expect(createPartnerSchema.safeParse({ ...ok, ...patch }).success).toBe(want));

it("엑셀: 금액은 숫자, 날짜는 날짜, 수식처럼 보이는 글자는 글자, 큰 금액은 값 보존", async () => {
  const bytes = await toXlsx({
    title: "시험", subtitle: ["조건"], columns: [{ header: "일자", type: "date", width: 10 }, { header: "품목", type: "text", width: 10 }, { header: "금액", type: "money", width: 10 }],
    rows: [["2026-11-30", "=HYPERLINK(\"http://x\")", 44_000_000n], ["2026-01-01", "a\u0000b", 9_999_999_999_999_999n]], footer: ["", "합계", 1n],
  });
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(bytes.buffer);
  const s = book.getWorksheet("시험")!;
  expect(s.getRow(4).getCell(1).value).toEqual(new Date("2026-11-30T00:00:00Z"));
  expect(s.getRow(4).getCell(2).type).toBe(ExcelJS.ValueType.String);
  expect(s.getRow(4).getCell(3).value).toBe(44_000_000);
  expect(s.getRow(4).getCell(3).numFmt).toBe("#,##0");
  expect(s.getRow(5).getCell(2).value).toBe("ab");
  expect(s.getRow(5).getCell(3).value).toBe("9999999999999999");
});
