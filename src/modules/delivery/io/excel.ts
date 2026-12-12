import ExcelJS from "exceljs";
import type { SheetSpec } from "@/io/types";
import { CONTACT_HEADERS, EXCEL_MAX_LINES, LINE_HEADERS, MAX_LINES, PRODUCT_HEADERS, receiverLine, senderLine } from "../lib";
import { TEMPLATE_XLSX_BASE64 } from "./template-data";

type NoteForExcel = {
  noteDate: string; senderCompany: string; senderAddress: string; senderName: string; senderPhone: string; method: string; boxCount: number;
  destAddress: string; receiverCompany: string; receiverName: string; receiverTitle: string; receiverPhone: string;
  lines: { pn: string; description: string; quantity: number }[];
};

/** 원본과 같은 납품확인서 엑셀 양식(로고 포함)에 채운다. 양식에는 제품 칸이 3줄뿐이다 */
export async function noteXlsx(n: NoteForExcel): Promise<Uint8Array<ArrayBuffer>> {
  if (n.lines.length > EXCEL_MAX_LINES) throw new RangeError(`엑셀 양식은 제품 ${EXCEL_MAX_LINES}줄까지입니다.`);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(Buffer.from(TEMPLATE_XLSX_BASE64, "base64") as unknown as ArrayBuffer);
  const ws = book.worksheets[0]!;
  const [y, m, d] = n.noteDate.split("-").map(Number);
  ws.getCell("C4").value = n.senderAddress;
  ws.getCell("C5").value = senderLine(n);
  ws.getCell("G3").value = new Date(Date.UTC(y!, m! - 1, d!));
  ws.getCell("C12").value = n.method;
  ws.getCell("F12").value = n.boxCount;
  ws.getCell("C14").value = n.destAddress;
  ws.getCell("C15").value = n.receiverCompany;
  ws.getCell("C16").value = receiverLine(n);
  for (let i = 0; i < EXCEL_MAX_LINES; i++) {
    const l = n.lines[i];
    ws.getCell(`E${8 + i}`).value = l?.pn ?? "";
    ws.getCell(`F${8 + i}`).value = l?.description ?? "";
    ws.getCell(`G${8 + i}`).value = l ? l.quantity : "";
  }
  return new Uint8Array(await book.xlsx.writeBuffer() as ArrayBuffer);
}

const stamp = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(d);

/** 품목 리스트 전체 내려받기(원본: products.xlsx). 다시 올릴 수 있게 품목코드·품목명 머리글을 쓴다 */
export function productSheet(rows: { pn: string; description: string; source: string; createdAt: Date; updatedAt: Date }[], today: string): SheetSpec {
  return {
    title: "품목 리스트", subtitle: [`${today} 기준 · ${rows.length}개`],
    columns: [
      { header: "품목코드", width: 30, type: "text" }, { header: "품목명", width: 80, type: "text" },
      { header: "등록 구분", width: 14, type: "text" }, { header: "등록일", width: 18, type: "text" }, { header: "수정일", width: 18, type: "text" },
    ],
    rows: rows.map((r) => [r.pn, r.description, r.source, stamp(r.createdAt), stamp(r.updatedAt)]),
  };
}

/** 품목 등록 양식: SKU(P/N)·Description 두 열 */
export function productTemplate(today: string): SheetSpec {
  return {
    title: "품목 등록 양식", subtitle: [`${today} · 한 줄에 품목 하나. 같은 SKU(P/N) 가 있으면 Description 을 갱신합니다.`],
    columns: [{ header: PRODUCT_HEADERS.pn, width: 30, type: "text" }, { header: PRODUCT_HEADERS.description, width: 80, type: "text" }],
    rows: [], blankRows: 200,
  };
}

/** 납품확인서 작성 화면의 납품품목 올리기 양식 */
export function lineTemplate(today: string): SheetSpec {
  return {
    title: "납품품목 양식", subtitle: [`${today} · 한 줄에 품목 하나(최대 ${MAX_LINES}줄). SKU(P/N) 만 쓰면 품목 DB 에서 Description 을 채웁니다. 수량을 비우면 1.`],
    columns: [{ header: LINE_HEADERS.pn, width: 30, type: "text" }, { header: LINE_HEADERS.description, width: 70, type: "text" }, { header: LINE_HEADERS.quantity, width: 10, type: "text" }],
    rows: [], blankRows: 30,
  };
}

const CONTACT_COLUMNS = [
  { header: CONTACT_HEADERS.company, width: 30, type: "text" }, { header: CONTACT_HEADERS.address, width: 50, type: "text" },
  { header: CONTACT_HEADERS.name, width: 14, type: "text" }, { header: CONTACT_HEADERS.title, width: 12, type: "text" }, { header: CONTACT_HEADERS.phone, width: 18, type: "text" },
] as const;

/** 거래처 등록 양식: 회사명은 필수, 나머지는 선택 */
export function contactTemplate(today: string): SheetSpec {
  return {
    title: "거래처 등록 양식", subtitle: [`${today} · 한 줄에 거래처(담당자) 하나. 다섯 칸 모두 필수, 연락처는 010-1234-5678 (숫자만 써도 됨). 다섯 칸이 모두 같은 거래처는 건너뜁니다.`],
    columns: [...CONTACT_COLUMNS], rows: [], blankRows: 200,
  };
}

export function contactSheet(rows: { company: string; address: string; name: string; title: string; phone: string; source: string }[], today: string): SheetSpec {
  return {
    title: "거래처 리스트", subtitle: [`${today} 기준 · ${rows.length}개`],
    columns: [...CONTACT_COLUMNS, { header: "등록 구분", width: 12, type: "text" }],
    rows: rows.map((r) => [r.company, r.address, r.name, r.title, r.phone, r.source]),
  };
}
