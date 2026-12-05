/**
 * 가져오기·내보내기 공용 계약. 업무 모듈은 SheetSpec 만 만들고 파일 형식은 어댑터가 맡는다.
 * 이카운트 양식은 src/io/ecount/ 에 SheetSpec ↔ 이카운트 열 변환기를 추가해 연결한다.
 */
export type Cell = string | bigint | number | null;
export type Column = { header: string; width: number; type: "text" | "date" | "money" | "number"; /** 입력 양식에서 고를 수 있는 값(목록 상자) */ choices?: readonly string[] };
export type SheetSpec = { title: string; subtitle: string[]; columns: Column[]; rows: Cell[][]; footer?: Cell[]; /** 입력 양식: 빈 줄 수만큼 서식과 목록 상자를 미리 넣는다 */ blankRows?: number };

export type ImportIssue = { row: number; column: string; message: string };
/** 엑셀에서 읽은 한 줄. row 는 엑셀의 행 번호(사람이 보는 번호) */
export type SheetRow = { row: number; values: Record<string, string> };
export interface SheetImporter<T> {
  /** 저장하지 않고 검증만 한다. 저장은 각 모듈의 service 를 거친다 */
  parse(rows: Record<string, string>[]): { records: T[]; issues: ImportIssue[] };
}
