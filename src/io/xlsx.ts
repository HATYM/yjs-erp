import ExcelJS from "exceljs";
import { toDbDate } from "@/lib/clock";
import type { Cell, Column, SheetSpec } from "./types";

const FORMAT: Record<Column["type"], string | undefined> = { text: "@", date: "yyyy-mm-dd", money: "#,##0", number: "#,##0" };

/** Excel 숫자는 15자리까지만 정확하다. 넘는 금액은 글자로 남겨 값이 바뀌지 않게 한다 */
function value(cell: Cell, type: Column["type"] | undefined) {
  if (cell === null) return null;
  if (typeof cell === "bigint") return cell > -(10n ** 15n) && cell < 10n ** 15n ? Number(cell) : cell.toString();
  if (type === "date" && typeof cell === "string" && cell) return toDbDate(cell);
  // 문자열은 항상 글자 셀로 저장되므로 "=..." 도 수식으로 실행되지 않는다. 제어문자는 파일을 깨뜨리므로 뺀다.
  return typeof cell === "string" ? cell.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, "") : cell;
}

export async function toXlsx(spec: SheetSpec): Promise<Uint8Array<ArrayBuffer>> {
  const book = new ExcelJS.Workbook();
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
  spec.columns.forEach((c, i) => { sheet.getColumn(i + 1).width = c.width; });
  return new Uint8Array(await book.xlsx.writeBuffer());
}
