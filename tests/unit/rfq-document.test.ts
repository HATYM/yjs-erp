import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { rfqMail, rfqWorkbook, type RfqDoc } from "@/modules/rfq/io/document";

const doc: RfqDoc = {
  rfqNo: "261218#01", title: "HPE 디스크 증설", dueDate: "2026-12-24", note: "급함 <긴급>", company: "주식회사 용진솔루션",
  senderName: "담당자", senderEmail: "staff@example.test", senderPhone: "010-0000-0000", partnerName: "대한스토리지(주)", language: "ko",
  lines: [{ condition: "New", pn: "870759-B21", pn2: "870795-001", itemName: "HPE 900GB SAS <HDD>", quantity: 24, note: "" }, { condition: "Refur", pn: "P04474-B21", pn2: "", itemName: "HPE 480GB SSD", quantity: 10, note: "재고 확인" }],
};

it("엑셀: 양식 열, 단가 빈칸, 공급가 수식, 합계", async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(await rfqWorkbook(doc)).buffer);
  const ws = wb.worksheets[0]!;
  expect(ws.getCell("A2").value).toBe("견 적 요 청 서");
  expect(ws.getCell("H1").value).toBe("261218#01");
  expect(ws.getRow(8).values).toEqual([undefined, "Condition", "P/N", "P/N#2", "제품명", "수량", "단가", "공급가", "비고"]);
  expect(ws.getRow(9).getCell(2).value).toBe("870759-B21");
  expect(ws.getRow(9).getCell(5).value).toBe(24);
  expect(ws.getRow(9).getCell(6).value).toBeNull();
  expect((ws.getRow(9).getCell(7).value as { formula: string }).formula).toBe('IF(F9="","",F9*E9)');
  expect((ws.getRow(11).getCell(7).value as { formula: string }).formula).toBe("SUM(G9:G10)");
  expect(ws.pageSetup.orientation).toBe("landscape");
});

it("영어 양식과 메일: 해외 업체는 영어, HTML 은 꺾쇠를 안전하게 바꾼다", async () => {
  const en = { ...doc, language: "en" as const };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(await rfqWorkbook(en)).buffer);
  expect(wb.worksheets[0]!.getCell("A2").value).toBe("REQUEST FOR QUOTATION");
  expect(rfqMail(en).subject).toBe("[RFQ] 261218#01 HPE 디스크 증설 - 주식회사 용진솔루션");
  const ko = rfqMail(doc);
  expect(ko.subject).toBe("[견적요청] 261218#01 HPE 디스크 증설 - 주식회사 용진솔루션");
  expect(ko.text).toContain("회신 기한: 2026-12-24");
  expect(ko.text).toContain("870759-B21\t870795-001\tHPE 900GB SAS <HDD>\t24");
  expect(ko.html).toContain("HPE 900GB SAS &lt;HDD&gt;");
  expect(ko.html).not.toContain("<HDD>");
  expect(ko.html).not.toContain("<긴급>");
});
