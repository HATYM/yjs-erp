import ExcelJS from "exceljs";
import { toDbDate } from "@/lib/clock";
import type { Cell, Column, SheetRow, SheetSpec } from "./types";

const FORMAT: Record<Column["type"], string | undefined> = { text: "@", date: "yyyy-mm-dd", money: "#,##0", number: "#,##0" };

/** Excel 숫자는 15자리까지만 정확하다. 넘는 금액은 글자로 남겨 값이 바뀌지 않게 한다 */
function value(cell: Cell, type: Column["type"] | undefined) {
  if (cell === null) return null;
  if (typeof cell === "bigint") return cell > -(10n ** 15n) && cell < 10n ** 15n ? Number(cell) : cell.toString();
  if (type === "date" && typeof cell === "string" && cell) return toDbDate(cell);
  // 문자열은 항상 글자 셀로 저장되므로 "=..." 도 수식으로 실행되지 않는다. 제어문자는 파일을 깨뜨리므로 뺀다.
  return typeof cell === "string" ? cell.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "") : cell;
}

export async function toXlsx(specs: SheetSpec | SheetSpec[]): Promise<Uint8Array<ArrayBuffer>> {
  const book = new ExcelJS.Workbook();
  for (const spec of Array.isArray(specs) ? specs : [specs]) addSheet(book, spec);
  return new Uint8Array(await book.xlsx.writeBuffer());
}

function addSheet(book: ExcelJS.Workbook, spec: SheetSpec) {
  const headRow = spec.subtitle.length + 2;
  const sheet = book.addWorksheet(spec.title, { views: [{ state: "frozen", ySplit: headRow }] });
  sheet.addRow([spec.title]).font = { bold: true, size: 14 };
  for (const s of spec.subtitle) sheet.addRow([s]);
  const head = sheet.addRow(spec.columns.map((c) => c.header));
  head.font = { bold: true };
  head.eachCell((c) => { c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE9EDF2" } }; });
  const add = (cells: Cell[]) => {
    const row = sheet.addRow(cells.map((c, i) => value(c, spec.columns[i]?.type)));
    spec.columns.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      const fmt = FORMAT[c.type];
      if (fmt) cell.numFmt = fmt;
      if (c.type === "money" || c.type === "number") cell.alignment = { horizontal: "right" };
    });
    return row;
  };
  spec.rows.forEach(add);
  if (spec.footer) add(spec.footer).font = { bold: true };
  for (let n = 0; n < (spec.blankRows ?? 0); n++) {
    const row = add(spec.columns.map(() => null));
    spec.columns.forEach((c, i) => {
      if (c.choices) row.getCell(i + 1).dataValidation = { type: "list", allowBlank: true, formulae: [`"${c.choices.join(",")}"`] };
    });
  }
  spec.columns.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width; });
}

/** 셀 값을 글자로. 날짜는 YYYY-MM-DD, 수식은 계산 결과, 서식 있는 글자는 글자만 */
function text(v: ExcelJS.CellValue): string {
  if (v === null || v === undefined) return "";
  // ExcelJS 는 엑셀 날짜를 UTC 자정으로 준다. 그래서 UTC 기준 연·월·일이 엑셀에 보이는 날짜다.
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : `${v.getUTCFullYear()}-${String(v.getUTCMonth() + 1).padStart(2, "0")}-${String(v.getUTCDate()).padStart(2, "0")}`;
  if (typeof v === "number") return Number.isFinite(v) ? (Number.isInteger(v) ? BigInt(v).toString() : String(v)) : "";
  if (typeof v === "string") return v.trim();
  if (typeof v === "boolean") return String(v);
  if ("richText" in v) return v.richText.map((r) => r.text).join("").trim();
  if ("result" in v) return text(v.result as ExcelJS.CellValue);
  if ("text" in v) return String(v.text).trim();
  return "";
}

export class SheetReadError extends Error {}

/**
 * 업로드한 엑셀에서 표를 읽는다. 위쪽 20줄 안에서 required 머리글이 모두 있는 줄을 찾아 그 아래를 읽고, 빈 줄은 건너뛴다.
 * 머리글 이름이 열을 정하므로 열 순서가 바뀌어도 된다.
 */
export async function readSheet(bytes: Uint8Array, required: readonly string[], maxRows: number): Promise<SheetRow[]> {
  const book = new ExcelJS.Workbook();
  try {
    await book.xlsx.load(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
  } catch {
    throw new SheetReadError("엑셀 파일(.xlsx)을 읽지 못했습니다. 내려받은 양식에 입력해 .xlsx 로 저장한 파일을 올리세요.");
  }
  for (const sheet of book.worksheets) {
    for (let r = 1; r <= Math.min(20, sheet.rowCount); r++) {
      const head = new Map<number, string>();
      sheet.getRow(r).eachCell((c, col) => { const h = text(c.value).replace(/\s+/g, ""); if (h) head.set(col, h); });
      const names = [...head.values()];
      if (!required.every((h) => names.includes(h.replace(/\s+/g, "")))) continue;
      const rows: SheetRow[] = [];
      for (let n = r + 1; n <= sheet.rowCount; n++) {
        const values: Record<string, string> = {};
        const line = sheet.getRow(n);
        for (const [col, name] of head) values[name] = text(line.getCell(col).value);
        if (!Object.values(values).some(Boolean)) continue;
        if (rows.length >= maxRows) throw new SheetReadError(`한 번에 ${maxRows}줄까지 올릴 수 있습니다. 파일을 나눠 올리세요.`);
        rows.push({ row: n, values });
      }
      return rows;
    }
  }
  throw new SheetReadError(`머리글(${required.join(", ")})이 있는 표를 찾지 못했습니다. 이 화면에서 내려받은 양식을 쓰세요.`);
}
