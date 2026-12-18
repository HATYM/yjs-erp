import ExcelJS from "exceljs";
import { expect, it } from "vitest";
import { rfqMail, rfqWorkbook, type RfqDoc } from "@/modules/rfq/io/document";
import { expandConditions } from "@/modules/rfq/lib";

const doc: RfqDoc = {
  rfqNo: "261218#01", title: "[견적요청_용진솔루션] HPE 디스크 증설", requestDate: "2026-12-18", dueDate: "2026-12-24", note: "급함 <긴급>", company: "주식회사 용진솔루션",
  senderName: "담당자", senderEmail: "staff@example.test", senderPhone: "010-0000-0000", partnerName: "가업체", greeting: "가업체 홍길동 팀장님", language: "ko",
  lines: [
    { condition: "New, Bulk", pn: "870759-B21", pn2: "870795-001", itemName: "HPE 900GB SAS <HDD>", quantity: 24, note: "" },
    { condition: "Refur", pn: "P04474-B21", pn2: "", itemName: "HPE 480GB SSD", quantity: 10, note: "재고 확인" },
  ],
};

it("Condition 여러 개는 한 줄씩 펼친다", () => {
  expect(expandConditions(doc.lines).map((l) => [l.condition, l.pn, l.quantity])).toEqual([["New", "870759-B21", 24], ["Bulk", "870759-B21", 24], ["Refur", "P04474-B21", 10]]);
  expect(expandConditions([{ condition: "" }, { condition: "Used" }])).toEqual([{ condition: "" }, { condition: "Used" }]);
});

it("엑셀: 회사 견적요청서 양식의 셀 서식", async () => {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(await rfqWorkbook(doc)).buffer);
  const ws = wb.worksheets[0]!;
  expect([1, 2, 3, 4, 5, 6, 7, 8].map((c) => ws.getColumn(c).width)).toEqual([12, 16, 12.875, 60, 8, 13, 15, 26]);
  expect(ws.model.merges).toEqual(expect.arrayContaining(["A2:H2", "E3:H3", "E4:H4", "B13:H15"]));
  expect(ws.getCell("A2").value).toBe("견 적 요 청 서");
  expect(ws.getCell("A2").font).toMatchObject({ size: 18, bold: true, name: "맑은 고딕" });
  expect([ws.getCell("A3").value, ws.getCell("E3").value, ws.getCell("A4").value, ws.getCell("B4").value]).toEqual(["To: 가업체", "㈜용진솔루션", "견적요청일", "2026-12-18"]);
  expect(ws.getCell("E4").value).toBe("담당자(010-0000-0000, staff@example.test)");
  expect([ws.getCell("A5").value, ws.getCell("A6").value, ws.getCell("B6").value, ws.getCell("H7").value]).toEqual([doc.title, "회신 기한", "2026-12-24", "[단위, 원, 부가세 별도]"]);
  expect(ws.getRow(3).height).toBe(20.1);
  expect(ws.getRow(8).values).toEqual([undefined, "Condition", "P/N", "P/N#2", "제품명", "수량", "단가", "공급가", "비고"]);
  expect(ws.getCell("A8").fill).toMatchObject({ fgColor: { argb: "FF0000FF" } });
  expect(ws.getCell("A8").font).toMatchObject({ bold: true, size: 10, color: { theme: 0 } });
  expect([9, 10, 11].map((r) => [ws.getCell(`A${r}`).value, ws.getCell(`B${r}`).value])).toEqual([["New", "870759-B21"], ["Bulk", "870759-B21"], ["Refur", "P04474-B21"]]);
  expect(ws.getCell("F9").value).toBeNull();
  expect(ws.getCell("F9").fill).toMatchObject({ fgColor: { argb: "FFFFF7D6" } });
  expect(ws.getCell("F9").numFmt).toBe("#,##0");
  expect(ws.getCell("E9").alignment).toMatchObject({ horizontal: "center", vertical: "middle" });
  expect(ws.getCell("D9").alignment).toMatchObject({ wrapText: true });
  expect((ws.getCell("G10").value as { formula: string }).formula).toBe('IF(F10="","",F10*E10)');
  expect(ws.getRow(9).height).toBe(27);
  expect(ws.getCell("A13").value).toBe("비고");
  expect(ws.getCell("B13").value).toBe("급함 <긴급>");
  expect(ws.getCell("A13").border).toMatchObject({ top: { style: "thin" }, left: { style: "thin" }, right: { style: "thin" } });
  // 비고 칸 바깥 테두리: B~H 윗줄, 아랫줄, B 왼쪽, H 오른쪽 (병합해도 칸마다 따로)
  const edge = (addr: string) => Object.keys(ws.getCell(addr).border ?? {}).filter((k) => (ws.getCell(addr).border as Record<string, unknown>)[k]).sort().join(",");
  expect(["B13", "C13", "E13", "H13"].map(edge)).toEqual(["left,top", "top", "top", "right,top"]);
  expect(["B14", "D14", "H14"].map(edge)).toEqual(["left", "", "right"]);
  expect(["B15", "G15", "H15"].map(edge)).toEqual(["bottom,left", "bottom", "bottom,right"]);
  expect(["A13", "A14", "A15"].map(edge)).toEqual(["left,right,top", "left,right", "bottom,left,right"]);
  expect(ws.pageSetup).toMatchObject({ orientation: "landscape", paperSize: 9, fitToWidth: 1 });
  // 시트 전체 흰색 단색 채우기(눈금선 감춤): 쓰지 않은 칸·글자 칸·비고 칸 모두 흰색, 머리글·단가 칸은 제 색
  for (const addr of ["A1", "A3", "E3", "H7", "G9", "B13", "J5", "Z40"]) expect(ws.getCell(addr).fill).toMatchObject({ type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } });
  expect(ws.getCell("A8").fill).toMatchObject({ fgColor: { argb: "FF0000FF" } });
  expect(ws.getCell("F9").fill).toMatchObject({ fgColor: { argb: "FFFFF7D6" } });
  expect(ws.getColumn(100).width).toBe(9);
});

it("메일: 회사 문구, Condition 은 한 줄씩, HTML 은 꺾쇠를 안전하게 바꾼다", () => {
  const m = rfqMail(doc);
  expect(m.subject).toBe("[견적요청_용진솔루션] HPE 디스크 증설 (261218#01)");
  expect(m.text.split("\n")).toEqual([
    "가업체 홍길동 팀장님, 안녕하세요.", "용진솔루션 담당자입니다.", "", "",
    "아래 품목의 견적을 요청드립니다.",
    "첨부한 엑셀의 단가 칸을 채워 이 메일로 회신해 주시면 감사하겠습니다. 귀사의 양식으로 견적서를 주셔도 무방합니다.",
    "요청 번호: 261218#01", "회신 기한: 2026-12-24", "비고: 급함 <긴급>",
    "Condition\tP/N\tP/N#2\t제품명\t수량\t비고",
    "New\t870759-B21\t870795-001\tHPE 900GB SAS <HDD>\t24\t",
    "Bulk\t870759-B21\t870795-001\tHPE 900GB SAS <HDD>\t24\t",
    "Refur\tP04474-B21\t\tHPE 480GB SSD\t10\t재고 확인",
    "", "관련하여 궁금하신 내용은 언제든지 연락 주십시오.", "", "고맙습니다.", "담당자 드림",
  ]);
  expect(m.html).toContain("HPE 900GB SAS &lt;HDD&gt;");
  expect(m.html).not.toContain("<HDD>");
  expect(m.html).not.toContain("<긴급>");
});
