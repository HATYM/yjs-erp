import ExcelJS from "exceljs";
import { companyMark, expandConditions, rfqSubject, shortCompany } from "../lib";

/** 견적요청서 한 장(메일 본문·엑셀 첨부 공용) */
export type RfqDoc = {
  rfqNo: string; title: string; requestDate: string; dueDate: string; note: string;
  company: string; senderName: string; senderEmail: string; senderPhone: string;
  /** 받는 업체 이름. 인사말은 greeting(없으면 "업체 담당자님") */
  partnerName: string; greeting?: string; language: "ko";
  lines: { condition: string; pn: string; pn2: string; itemName: string; quantity: number; note: string }[];
};

const HEADERS = ["Condition", "P/N", "P/N#2", "제품명", "수량", "단가", "공급가", "비고"] as const;
const thin = { style: "thin" } as const;
const box: Partial<ExcelJS.Borders> = { top: thin, left: thin, bottom: thin, right: thin };
const base = { name: "맑은 고딕", family: 3, charset: 129, scheme: "minor" } as const;
const f11 = { ...base, size: 11, color: { theme: 1 } } as Partial<ExcelJS.Font>;
const f10 = { ...base, size: 10 } as Partial<ExcelJS.Font>;
/** 시트 전체를 흰색 단색으로 채워 눈금선을 감춘다(양식과 같이: 셀 서식 › 채우기 › 단색). 테두리 있는 칸만 선이 보인다 */
const white: ExcelJS.Fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFFFFF" } };
const LAST_COLUMN = 16384;

/**
 * 업체가 단가를 채워 회신할 엑셀. 회사 견적요청서 양식(첨부 (견적요청서).xlsx)의 셀 서식을 그대로 따른다:
 * A4 가로·한 장 너비, 열 너비 12·16·12.875·60·8·13·15·26, 1~7행 높이 20.1·그 아래 27,
 * 8행 머리글(파랑 바탕·흰 굵은 글씨), 단가 칸 노랑, 공급가 수식, 아래 비고 칸(B~H 3줄 병합).
 */
export async function rfqWorkbook(d: RfqDoc): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("견적요청서", {
    properties: { defaultRowHeight: 27 },
    pageSetup: { paperSize: 9, orientation: "landscape", fitToPage: true, fitToWidth: 1, fitToHeight: 0, margins: { left: 0.5, right: 0.5, top: 0.6, bottom: 0.6, header: 0.3, footer: 0.3 } },
  });
  // 시트 전체 흰색 채우기: 칸을 만들기 전에 열 서식으로 준다. 새 칸은 이 색을 물려받고, 머리글·단가 칸은 제 색으로 덮는다
  for (let col = 1; col <= LAST_COLUMN; col++) {
    const column = ws.getColumn(col);
    column.width = [12, 16, 12.875, 60, 8, 13, 15, 26][col - 1] ?? 9;
    column.style = { fill: white };
  }
  for (let r = 1; r <= 7; r++) ws.getRow(r).height = 20.1;
  const text = (addr: string, value: string, right = false) =>
    Object.assign(ws.getCell(addr), { value, font: f11, alignment: { vertical: "middle", ...(right ? { horizontal: "right" } : {}) } });

  ws.mergeCells("A2:H2");
  Object.assign(ws.getCell("A2"), { value: "견 적 요 청 서", font: { ...base, size: 18, bold: true }, alignment: { horizontal: "center", vertical: "middle" } });
  text("A3", `To: ${d.partnerName}`);
  ws.mergeCells("E3:H3");
  text("E3", companyMark(d.company), true);
  text("A4", "견적요청일");
  text("B4", d.requestDate);
  ws.mergeCells("E4:H4");
  text("E4", `${d.senderName}(${[d.senderPhone, d.senderEmail].filter(Boolean).join(", ")})`, true);
  text("A5", d.title);
  text("A6", "회신 기한");
  text("B6", d.dueDate);
  Object.assign(ws.getCell("H7"), { value: "[단위, 원, 부가세 별도]", font: { ...base, size: 9, color: { theme: 1 } }, alignment: { horizontal: "right", vertical: "middle" } });

  const head = ws.getRow(8);
  head.height = 27;
  HEADERS.forEach((h, i) => Object.assign(head.getCell(i + 1), {
    value: h, border: box, font: { ...f10, bold: true, color: { theme: 0 } }, alignment: { horizontal: "center", vertical: "middle" },
    fill: { type: "pattern", pattern: "solid", fgColor: { argb: "FF0000FF" } },
  }));

  const lines = expandConditions(d.lines);
  lines.forEach((l, i) => {
    const r = 9 + i;
    const row = ws.getRow(r);
    row.height = 27;
    row.values = [l.condition, l.pn, l.pn2, l.itemName, l.quantity, null, { formula: `IF(F${r}="","",F${r}*E${r})` }, l.note];
    for (let c = 1; c <= 8; c++) {
      Object.assign(row.getCell(c), { border: box, font: f10, alignment: { vertical: "middle", ...(c === 4 || c === 8 ? { wrapText: true } : {}), ...(c === 5 ? { horizontal: "center" } : {}) } });
    }
    row.getCell(6).numFmt = "#,##0";
    row.getCell(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFFF7D6" } };
    row.getCell(7).numFmt = "#,##0";
  });

  // 품목 아래 한 줄 띄고 비고 칸(A: 비고, B~H 3줄 병합, 바깥 테두리)
  const n = 9 + lines.length + 1;
  // 병합한 칸들은 서식 객체 하나를 함께 쓴다(ExcelJS). 칸마다 새 서식 객체를 줘야 칸별 테두리(바깥 테두리)가 따로 남는다
  ws.mergeCells(`B${n}:H${n + 2}`);
  for (let r = n; r <= n + 2; r++) {
    ws.getRow(r).height = 27;
    for (let c = 1; c <= 8; c++) {
      ws.getRow(r).getCell(c).style = {
        font: f11, fill: white,
        alignment: c === 1 ? { vertical: "middle" } : { vertical: "middle", wrapText: true },
        border: {
          ...(r === n ? { top: thin } : {}), ...(r === n + 2 ? { bottom: thin } : {}),
          ...(c <= 2 ? { left: thin } : {}), ...(c === 1 || c === 8 ? { right: thin } : {}),
        },
      };
    }
  }
  ws.getCell(`A${n}`).value = "비고";
  ws.getCell(`B${n}`).value = d.note || null;
  ws.pageSetup.printArea = `A1:H${n + 4}`;

  return Buffer.from(await wb.xlsx.writeBuffer());
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/** 메일 제목·본문(글·HTML). 문구는 회사에서 정한 대로 */
export function rfqMail(d: RfqDoc) {
  const subject = rfqSubject(d.rfqNo, d.title);
  const intro = [
    `${d.greeting ?? `${d.partnerName} 담당자님`}, 안녕하세요.`, `${shortCompany(d.company)} ${d.senderName}입니다.`, "", "",
    "아래 품목의 견적을 요청드립니다.",
    "첨부한 엑셀의 단가 칸을 채워 이 메일로 회신해 주시면 감사하겠습니다. 귀사의 양식으로 견적서를 주셔도 무방합니다.",
    `요청 번호: ${d.rfqNo}`,
    ...(d.dueDate ? [`회신 기한: ${d.dueDate}`] : []),
    ...(d.note ? [`비고: ${d.note}`] : []),
  ];
  const outro = ["관련하여 궁금하신 내용은 언제든지 연락 주십시오.", "", "고맙습니다.", `${d.senderName} 드림`];
  const cols = [HEADERS[0], HEADERS[1], HEADERS[2], HEADERS[3], HEADERS[4], HEADERS[7]];
  const rows = expandConditions(d.lines).map((l) => [l.condition, l.pn, l.pn2, l.itemName, String(l.quantity), l.note]);
  const text = [...intro, cols.join("\t"), ...rows.map((r) => r.join("\t")), "", ...outro].join("\n");
  const cell = "border:1px solid #c8ced6;padding:4px 8px;font-size:13px;";
  const para = (lines: string[]) => lines.map((g) => (g ? `<p style="margin:0 0 4px">${esc(g)}</p>` : "<br>")).join("\n");
  const html = `<div style="font-family:'Malgun Gothic',Arial,sans-serif;font-size:14px;color:#16202c">
${para(intro)}
<table style="border-collapse:collapse;margin:8px 0 16px">
<thead><tr>${cols.map((c) => `<th style="${cell}background:#e9edf2;text-align:center">${esc(c)}</th>`).join("")}</tr></thead>
<tbody>${rows.map((r) => `<tr>${r.map((c) => `<td style="${cell}text-align:center">${esc(c)}</td>`).join("")}</tr>`).join("\n")}</tbody>
</table>
${para(outro)}
</div>`;
  return { subject, text, html };
}
