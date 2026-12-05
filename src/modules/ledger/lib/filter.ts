import type { DocKind } from "./types";
import { TERMS } from "./terms";

export const FILTERS = [["all", "전체"], ["unpaid", "잔액 있음"], ["OPEN", "미결"], ["PARTIAL", "부분"], ["OVERDUE", "연체"], ["DONE", "완료"]] as const;
export type StatusFilter = (typeof FILTERS)[number][0];
export const SORTS = ["date", "no", "partner", "total", "balance", "due"] as const;
export type SortKey = (typeof SORTS)[number];
export const PAGE_SIZE = 20;

export type BookFilter = { status: StatusFilter; partner: string; q: string; from: string; to: string; sort: SortKey; dir: "asc" | "desc"; page: number };
type Params = Record<string, string | string[] | undefined>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const one = (v: string | string[] | undefined): string => (Array.isArray(v) ? v[0] : v) ?? "";
export const uuidOrEmpty = (v: string | string[] | undefined): string => (UUID.test(one(v)) ? one(v) : "");

/** 주소창의 값은 믿지 않는다. 잘못된 값은 기본값으로 바꾼다 */
export function parseBookFilter(p: Params, isDate: (s: string) => boolean): BookFilter {
  const status = FILTERS.find(([k]) => k === one(p.status))?.[0] ?? "all";
  const sort = SORTS.find((s) => s === one(p.sort)) ?? "date";
  const date = (v: string) => (isDate(v) ? v : "");
  const page = Number.parseInt(one(p.page), 10);
  return {
    status, partner: uuidOrEmpty(p.partner), q: one(p.q).trim().slice(0, 100), from: date(one(p.from)), to: date(one(p.to)),
    sort, dir: one(p.dir) === "asc" ? "asc" : "desc", page: page > 0 && page < 100_000 ? page : 1,
  };
}

/** 현재 조건에서 일부만 바꾼 주소. 조건이 바뀌면 1쪽으로 돌아간다 */
export function bookHref(kind: DocKind, f: BookFilter, patch: Partial<BookFilter> & { doc?: string; form?: "new" | "edit" | "import" } = {}): string {
  const { doc, form, ...rest } = patch;
  const next = { ...f, ...(Object.keys(rest).length && rest.page === undefined ? { page: 1 } : {}), ...rest };
  const q = new URLSearchParams();
  if (next.status !== "all") q.set("status", next.status);
  for (const k of ["partner", "q", "from", "to"] as const) if (next[k]) q.set(k, next[k]);
  if (next.sort !== "date") q.set("sort", next.sort);
  if (next.dir !== "desc") q.set("dir", next.dir);
  if (next.page > 1) q.set("page", String(next.page));
  if (doc) q.set("doc", doc);
  if (form) q.set("form", form);
  const s = q.toString();
  return TERMS[kind].path + (s ? `?${s}` : "");
}

/** 화면과 같은 조건의 엑셀 주소 (쪽 번호는 무시하고 전체를 내려받는다) */
export function exportHref(kind: DocKind, f: BookFilter): string {
  return `/api/export${bookHref(kind, { ...f, page: 1 })}`;
}
