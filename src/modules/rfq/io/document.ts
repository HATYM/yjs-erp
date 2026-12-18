import ExcelJS from "exceljs";

/** 견적요청서 한 장(메일 본문·엑셀 첨부 공용) */
export type RfqDoc = {
  rfqNo: string; title: string; dueDate: string; note: string;
  company: string; senderName: string; senderEmail: string; senderPhone: string;
  partnerName: string; language: "ko" | "en";
  lines: { condition: string; pn: string; pn2: string; itemName: string; quantity: number; note: string }[];
};

const T = {
  ko: {
    title: "견 적 요 청 서", headers: ["Condition", "P/N", "P/N#2", "제품명", "수량", "단가", "공급가", "비고"], due: "회신 기한", note: "비고", total: "합계",
    fill: "단가 칸을 채워 회신해 주시기 바랍니다.",
  },
  en: {
    title: "REQUEST FOR QUOTATION", headers: ["Condition", "P/N", "P/N#2", "Description", "Qty", "Unit Price", "Amount", "Remarks"], due: "Reply by", note: "Remarks", total: "Total",
    fill: "Please fill in the unit prices and reply.",
  },
} as const;

/** 매입처가 단가를 채워 회신할 엑셀. 견적요청서 양식(A4 가로, 8열)을 따른다 */
export async function rfqWorkbook(d: RfqDoc): Promise<Buffer> {
  const t = T[d.language];
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(d.language === "en" ? "RFQ" : "견적요청서", {
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
  });
  [12, 16, 16, 44, 8, 13, 15, 26].forEach((w, i) => { ws.getColumn(i + 1).width = w; });
  const font = { name: "맑은 고딕", size: 10 };
  ws.getCell("H1").value = d.rfqNo;
  ws.getCell("H1").alignment = { horizontal: "right" };
  ws.mergeCells("A2:H2");
  Object.assign(ws.getCell("A2"), { value: t.title, font: { ...font, size: 18, bold: true }, alignment: { horizontal: "center", vertical: "middle" } });
  ws.getRow(2).height = 32;
  const right = (row: number, text: string) => { ws.mergeCells(`E${row}:H${row}`); Object.assign(ws.getCell(`E${row}`), { value: text, alignment: { horizontal: "right" } }); };
  if (d.partnerName) ws.getCell("A4").value = `To: ${d.partnerName}`;
  ws.getCell("A5").value = d.title;
  right(4, d.company);
  right(5, `${d.senderName}(${d.senderEmail})`);
  if (d.senderPhone) right(6, `${d.language === "en" ? "Tel" : "M"} : ${d.senderPhone}`);
  const head = ws.getRow(8);
  t.headers.forEach((h, i) => { head.getCell(i + 1).value = h; });
  const border: Partial<ExcelJS.Borders> = { top: { style: "thin" }, left: { style: "thin" }, bottom: { style: "thin" }, right: { style: "thin" } };
  head.eachCell((c) => Object.assign(c, { font: { ...font, bold: true }, border, alignment: { horizontal: "center", vertical: "middle" }, fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9EDF2" } } }));
  head.height = 22;
  d.lines.forEach((l, i) => {
    const r = 9 + i;
    const row = ws.getRow(r);
    row.values = [l.condition, l.pn, l.pn2, l.itemName, l.quantity, null, { formula: `IF(F${r}="","",F${r}*E${r})` }, l.note];
    for (let c = 1; c <= 8; c++) Object.assign(row.getCell(c), { border, font, alignment: { vertical: "middle", wrapText: c === 4 || c === 8, horizontal: c === 5 ? "center" : undefined } });
    for (const c of [6, 7]) row.getCell(c).numFmt = "#,##0";
    row.getCell(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7D6" } };
  });
  const last = 8 + d.lines.length;
  const sum = ws.getRow(last + 1);
  sum.getCell(4).value = t.total;
  sum.getCell(7).value = { formula: `SUM(G9:G${last})` };
  sum.getCell(7).numFmt = "#,##0";
  sum.font = { ...font, bold: true };
  let r = last + 3;
  if (d.dueDate) { ws.getCell(`A${r}`).value = t.due; ws.getCell(`B${r}`).value = d.dueDate; r++; }
  ws.getCell(`A${r}`).value = t.note;
  ws.mergeCells(`B${r}:H${r + 2}`);
  Object.assign(ws.getCell(`B${r}`), { value: [d.note, t.fill].filter(Boolean).join("\n"), alignment: { vertical: "top", wrapText: true } });
  ws.pageSetup.printArea = `A1:H${r + 2}`;
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 메일 제목·본문(글·HTML) */
export function rfqMail(d: RfqDoc) {
  const t = T[d.language];
  const en = d.language === "en";
  const subject = en ? `[RFQ] ${d.rfqNo} ${d.title} - ${d.company}` : `[견적요청] ${d.rfqNo} ${d.title} - ${d.company}`;
  const greeting = en
    ? [`Dear ${d.partnerName},`, "", "We would like to request a quotation for the items below.", "Please fill in the unit prices in the attached Excel file and reply to this email."]
    : [`${d.partnerName} 담당자님, 안녕하세요.`, `${d.company} ${d.senderName}입니다.`, "", "아래 품목의 견적을 요청드립니다.", "첨부한 엑셀의 단가 칸을 채워 이 메일로 회신해 주시기 바랍니다."];
  const info = [
    `${en ? "Request No." : "요청 번호"}: ${d.rfqNo}`,
    ...(d.dueDate ? [`${t.due}: ${d.dueDate}`] : []),
    ...(d.note ? [`${t.note}: ${d.note}`] : []),
  ];
  const sign = [d.company, `${d.senderName} (${d.senderEmail})`, ...(d.senderPhone ? [`${en ? "Tel" : "M"}: ${d.senderPhone}`] : [])];
  const cols = [t.headers[0], t.headers[1], t.headers[2], t.headers[3], t.headers[4], t.headers[7]];
  const rows = d.lines.map((l) => [l.condition, l.pn, l.pn2, l.itemName, String(l.quantity), l.note]);
  const text = [...greeting, "", ...info, "", cols.join("\t"), ...rows.map((r) => r.join("\t")), "", ...sign].join("\n");
  const cell = "border:1px solid #c8ced6;padding:4px 8px;font-size:13px;";
  const html = `<div style="font-family:'Malgun Gothic',Arial,sans-serif;font-size:14px;color:#16202c">
${greeting.map((g) => (g ? `<p style="margin:0 0 4px">${esc(g)}</p>` : "<br>")).join("\n")}
<p style="margin:12px 0 8px">${info.map(esc).join("<br>")}</p>
<table style="border-collapse:collapse;margin:8px 0 16px">
<thead><tr>${cols.map((c) => `<th style="${cell}background:#e9edf2;text-align:center">${esc(c)}</th>`).join("")}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c, i) => `<td style="${cell}${i === 4 ? "text-align:right;" : ""}">${esc(c)}</td>`).join("")}</tr>`).join("\n")}</tbody>
</table>
<p style="margin:0;color:#5b6878">${sign.map(esc).join("<br>")}</p>
</div>`;
  return { subject, text, html };
}
