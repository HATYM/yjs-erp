/**
 * 견적요청 순수 함수와 상수. React·Prisma·Next 를 import 하지 않는다.
 */
export const SOURCINGS = ["국내", "해외"] as const;
export type Sourcing = (typeof SOURCINGS)[number];
/** 매입처 소싱 구분. 둘 다 국내 회사이고 메일은 모두 한국어로 보낸다(업체를 고를 때 묶음만 나눈다) */
export const SOURCING_LABEL: Record<Sourcing | "", string> = { 국내: "국내 업체", 해외: "해외 업체", "": "구분 없음" };
export const SOURCING_HINT: Record<Sourcing | "", string> = { 국내: "국내 재고 운영", 해외: "해외 소싱", "": "" };

export const MAX_LINES = 300;
export const MAX_VENDORS = 50;
export const PAGE_SIZE = 20;

export type LineInput = { condition: string; pn: string; pn2: string; itemName: string; quantity: string; note: string };
export const LINE_KEYS = ["condition", "pn", "pn2", "itemName", "quantity", "note"] as const;
export type LineKey = (typeof LINE_KEYS)[number];
export const blankLine = (): LineInput => ({ condition: "", pn: "", pn2: "", itemName: "", quantity: "", note: "" });
export const isBlankLine = (l: LineInput) => LINE_KEYS.every((k) => !l[k].trim());

// ── 요청 번호 ─────────────────────────────────────
/** 2026-12-18 → 261218 */
export const rfqDay = (date: string) => `${date.slice(2, 4)}${date.slice(5, 7)}${date.slice(8, 10)}`;
/** 261218#01. 100건이 넘으면 3자리 */
export const formatRfqNo = (day: string, seq: number) => `${day}#${String(seq).padStart(2, "0")}`;

// ── 엑셀·표 붙여넣기 ─────────────────────────────────
/**
 * 엑셀에서 복사한 글(탭·줄바꿈 구분)을 칸으로 나눈다. 셀 안 줄바꿈은 엑셀이 "…" 로 감싸 준다.
 */
export function splitTsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cell = "", i = 0, quoted = false;
  const src = text.replace(/\r\n?/g, "\n");
  while (i < src.length) {
    const ch = src[i]!;
    if (quoted) {
      if (ch === '"' && src[i + 1] === '"') { cell += '"'; i += 2; continue; }
      if (ch === '"') { quoted = false; i++; continue; }
      cell += ch; i++; continue;
    }
    if (ch === '"' && cell === "") { quoted = true; i++; continue; }
    if (ch === "\t") { row.push(cell); cell = ""; i++; continue; }
    if (ch === "\n") { row.push(cell); rows.push(row); row = []; cell = ""; i++; continue; }
    cell += ch; i++;
  }
  if (cell !== "" || row.length) { row.push(cell); rows.push(row); }
  return rows;
}

const HEADER: [LineKey | "skip", RegExp][] = [
  ["condition", /^(condition|cond|cdt|상태|컨디션|구분\s*\(?new)/i],
  ["pn2", /^(p\/?n\s*#?\s*2|pn2|spare|부품\s*번호|구분)$/i],
  ["pn", /^(p\/?n|part\s*(no|number|#)?\.?|품번|모델(명)?|model)$/i],
  ["itemName", /^(제품명|품명|품목(명)?|description|desc\.?|item|product|사양|규격)$/i],
  ["quantity", /^(수량|qty|q'?ty|quantity|ea)$/i],
  ["note", /^(비고|remarks?|note|memo|메모)$/i],
  ["skip", /^(단가|공급가|금액|합계|unit\s*price|price|amount|total|no\.?|번호|순번|#)$/i],
];
/** 머리글 칸이 어느 열인지. 모르면 null */
export function headerKey(cell: string): LineKey | "skip" | null {
  const t = cell.replace(/\s+/g, " ").trim();
  if (!t) return null;
  return HEADER.find(([, re]) => re.test(t))?.[0] ?? null;
}

/** 견적요청서 양식의 열 순서 */
const TEMPLATE_ORDER: (LineKey | "skip")[] = ["condition", "pn", "pn2", "itemName", "quantity", "skip", "skip", "note"];

export type ParsedPaste = { lines: LineInput[]; headerFound: boolean; skipped: number };

/**
 * 붙여넣은 표를 품목 줄로 바꾼다.
 * 첫 줄에 머리글(Condition, P/N, 제품명, 수량…)이 두 개 이상 있으면 이름으로 열을 맞추고, 없으면 견적요청서 양식 순서로 읽는다.
 * 한 칸짜리 글은 제품명으로 본다. 빈 줄과 양식 머리 부분(제목·회사명)은 건너뛴다.
 */
export function parsePastedItems(text: string): ParsedPaste {
  const rows = splitTsv(text).map((r) => r.map((c) => c.trim()));
  let order: (LineKey | "skip" | null)[] | null = null;
  let start = 0, headerFound = false;
  for (let r = 0; r < Math.min(rows.length, 15); r++) {
    const keys = rows[r]!.map(headerKey);
    if (keys.filter((k) => k && k !== "skip").length >= 2) { order = keys; start = r + 1; headerFound = true; break; }
  }
  const lines: LineInput[] = [];
  let skipped = 0;
  for (const cells of rows.slice(start)) {
    if (cells.every((c) => !c)) continue;
    const line = blankLine();
    if (order) {
      cells.forEach((c, i) => { const k = order![i]; if (k && k !== "skip") line[k] = line[k] ? `${line[k]} ${c}`.trim() : c; });
    } else if (cells.filter(Boolean).length === 1 && cells.length <= 2) {
      line.itemName = cells.find(Boolean)!;
    } else {
      cells.forEach((c, i) => { const k = TEMPLATE_ORDER[i]; if (k && k !== "skip") line[k] = c; });
    }
    line.quantity = line.quantity.replace(/\s*(ea|개|식|set|pcs?)\.?$/i, "");
    if (!line.itemName && !line.pn && !line.quantity) { skipped++; continue; }
    lines.push(line);
  }
  return { lines, headerFound, skipped };
}

/** "1,000" → 1000. 1 이상의 정수가 아니면 null */
export function parseQuantity(text: string): number | null {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d{1,7}$/.test(t)) return null;
  const n = Number(t);
  return n >= 1 ? n : null;
}

/** 각 줄의 입력 문제(없으면 빈 객체). 화면에서 칸을 빨갛게 칠할 때 쓴다 */
export function lineProblems(l: LineInput): Partial<Record<LineKey, string>> {
  const out: Partial<Record<LineKey, string>> = {};
  if (!l.itemName.trim() && !l.pn.trim()) out.itemName = "제품명이나 P/N 중 하나는 입력하세요.";
  if (parseQuantity(l.quantity) === null) out.quantity = "수량은 1 이상의 정수로 입력하세요.";
  return out;
}

// ── 목록 조건 ─────────────────────────────────────
type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
export type RfqFilter = { q: string; page: number };
export const parseRfqFilter = (p: Params): RfqFilter => ({
  q: one(p.q).trim().slice(0, 200),
  page: Math.max(1, Math.min(10_000, Math.trunc(Number(one(p.page))) || 1)),
});
export function rfqHref(f: RfqFilter, patch: Partial<RfqFilter> = {}): string {
  const n = { ...f, ...patch };
  const q = new URLSearchParams();
  if (n.q) q.set("q", n.q);
  if (n.page > 1) q.set("page", String(n.page));
  const s = q.toString();
  return s ? `/rfq?${s}` : "/rfq";
}

/** 파일 이름: (견적요청) 261218#01 제목 */
export const rfqFileName = (rfqNo: string, title: string) => `(견적요청) ${rfqNo} ${title}`.replace(/[\\/:*?"<>|]/g, "_").slice(0, 150);
