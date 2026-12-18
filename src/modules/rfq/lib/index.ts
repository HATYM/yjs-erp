/**
 * 견적요청 순수 함수와 상수. React·Prisma·Next 를 import 하지 않는다.
 */
export const SOURCINGS = ["국내", "해외"] as const;
export type Sourcing = (typeof SOURCINGS)[number];
/** 매입처 소싱 구분. 둘 다 국내 회사이고 메일은 모두 한국어로 보낸다(업체를 고를 때 묶음만 나눈다) */
export const SOURCING_LABEL: Record<Sourcing | "", string> = { 국내: "국내 업체", 해외: "해외 업체", "": "구분 없음" };
export const SOURCING_HINT: Record<Sourcing | "", string> = { 국내: "국내 재고 운영", 해외: "해외 소싱", "": "" };

/** 품목 상태(Condition) 콤보박스 */
export const CONDITIONS = ["New", "Bulk", "Refur", "Renew"] as const;
const CONDITION_ALIASES: [RegExp, (typeof CONDITIONS)[number]][] = [
  [/^(new|신품|새제품|정품)$/i, "New"], [/^(bulk|벌크)$/i, "Bulk"],
  [/^(refur|refurb(ished)?|ref|리퍼(브)?|중고)$/i, "Refur"], [/^(renew(ed)?|리뉴(얼)?)$/i, "Renew"],
];
const oneCondition = (t: string) => CONDITION_ALIASES.find(([re]) => re.test(t))?.[1] ?? t;
/**
 * Condition 은 여러 개를 고를 수 있다("New, Refur"). 붙여 넣은 값도 목록 값으로 맞추고 목록 순서로 정렬한다.
 * 목록에 없는 값은 뒤에 그대로 둔다.
 */
export function normalizeCondition(text: string): string {
  const parts = [...new Set(text.split(/\s*[,/|·]\s*|\s+/).map((t) => t.trim()).filter(Boolean).map(oneCondition))];
  const known = CONDITIONS.filter((c) => parts.includes(c));
  return [...known, ...parts.filter((p) => !(CONDITIONS as readonly string[]).includes(p))].join(", ");
}
/** 회사 이름의 법인 표시를 뗀다: 주식회사 용진솔루션 → 용진솔루션 */
export const shortCompany = (name: string) => name.replace(/^\s*(주식회사|\(주\)|㈜)\s*|\s*(주식회사|\(주\)|㈜)\s*$/g, "").trim();
/** 견적요청서에 쓰는 회사 이름: ㈜용진솔루션 */
export const companyMark = (name: string) => (shortCompany(name) ? `㈜${shortCompany(name)}` : "");

/**
 * Condition 을 여러 개 고른 품목은 Condition 마다 한 줄로 펼친다(메일·엑셀).
 * New, Bulk · P28352-B21 · 6 → New · P28352-B21 · 6 / Bulk · P28352-B21 · 6
 */
export function expandConditions<T extends { condition: string }>(lines: T[]): T[] {
  return lines.flatMap((l) => {
    const parts = normalizeCondition(l.condition).split(", ").filter(Boolean);
    return parts.length > 1 ? parts.map((condition) => ({ ...l, condition })) : [l];
  });
}

/** Condition 문자열 → 고른 값 목록 */
export const conditionSet = (text: string) => new Set(normalizeCondition(text).split(", ").filter(Boolean));

/** 요청 제목 앞머리: [견적요청_용진솔루션] 뒤에 제조사·대표 항목을 쓴다 */
export const titlePrefix = (company: string) => `[견적요청_${shortCompany(company) || "회사"}] `;
/** 새 요청 제목 서식. OOO 를 제조사·대표 항목으로 바꿔 쓴다 */
export const TITLE_BLANK = "OOO";
export const titleTemplate = (company: string) => `${titlePrefix(company)}제조사_${TITLE_BLANK}`;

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
    line.condition = normalizeCondition(line.condition);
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

/** 파일 이름: 제목 261218#01 (제목에 [견적요청_…] 이 없으면 붙인다) */
export const rfqFileName = (rfqNo: string, title: string) =>
  `${/견적요청/.test(title) ? title : `(견적요청) ${title}`} ${rfqNo}`.replace(/[\\/:*?"<>|]/g, "_").slice(0, 150);

/** 메일 제목: 요청 제목 그대로 + 번호 */
export const rfqSubject = (rfqNo: string, title: string) => `${/견적요청/.test(title) ? title : `[견적요청] ${title}`} (${rfqNo})`;

// ── 견적 업체 ─────────────────────────────────────
export type VendorInput = { sourcing: string; name: string; contact: string; title: string; email: string };
/** 인사말 받는 사람: 가업체 홍길동 팀장님 / 나업체 김철수 님 / 다업체 담당자님 */
export function greetingName(v: { name: string; contact: string; title: string }): string {
  const contact = v.contact.trim(), title = v.title.trim().replace(/님$/, "");
  if (!contact) return `${v.name} 담당자님`;
  return title ? `${v.name} ${contact} ${title}님` : `${v.name} ${contact} 님`;
}

const VENDOR_HEADER: [keyof VendorInput, RegExp][] = [
  ["sourcing", /^(구분|소싱|국내\/?해외)$/], ["name", /^(업체(명)?|회사(명)?|상호)$/], ["contact", /^(담당자|성명|이름)$/],
  ["title", /^(직함|직급|직위|호칭)$/], ["email", /^(이메일|e-?mail|메일)$/i],
];
/** 표 첫 열의 '선택'·'체크박스' 같은 칸은 건너뛴다 */
const SKIP_CELL = /^(선택|체크박스|☐|□|v|✓|✔)$/i;
const EMAIL = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;

/**
 * 업체 목록 붙여넣기(엑셀 표): 구분·업체·담당자·직함·이메일.
 * - 머리글 줄(업체·이메일 등)이 어디에 있든 그 열 순서로 읽고, 없으면 구분·업체·담당자·직함·이메일 순서로 읽는다.
 * - 첫 열의 '선택'·'체크박스' 칸은 건너뛴다.
 * - 구분 열이 없으면 위에 있는 '국내'·'해외' 제목 줄을 구분으로 쓴다.
 * 문제 있는 줄은 errors 로 돌려준다(줄 번호는 붙여 넣은 내용의 줄, 1부터).
 */
export function parsePastedVendors(text: string): { vendors: VendorInput[]; errors: string[] } {
  const rows = splitTsv(text).map((r, n) => ({ n: n + 1, cells: r.map((c) => c.replace(/[\u3000\u00a0]/g, " ").trim()) }))
    .map((r) => ({ ...r, cells: SKIP_CELL.test(r.cells[0] ?? "") ? r.cells.slice(1) : r.cells }))
    .filter((r) => r.cells.some(Boolean));
  let order: (keyof VendorInput | null)[] = ["sourcing", "name", "contact", "title", "email"];
  let group = "";
  const vendors: VendorInput[] = [], errors: string[] = [];
  for (const { n, cells } of rows) {
    const filled = cells.filter(Boolean);
    if (filled.length === 1 && /^(국내|해외)( 업체)?$/.test(filled[0]!)) { group = filled[0]!.slice(0, 2); continue; }
    const head = cells.map((c) => VENDOR_HEADER.find(([, re]) => re.test(c))?.[0] ?? null);
    if (head.filter(Boolean).length >= 2) { order = head; continue; }
    const v: VendorInput = { sourcing: "", name: "", contact: "", title: "", email: "" };
    // 머리글 없이 구분 칸이 빠진 줄(제목 줄 아래, 업체부터 시작): 한 칸씩 당겨 읽는다
    const shift = group && order[0] === "sourcing" && !/^(국내|해외)/.test(cells[0] ?? "") ? 1 : 0;
    cells.forEach((c, j) => { const k = order[j + shift]; if (k) v[k] = c; });
    if (!v.sourcing) v.sourcing = group;
    const line = `${n}번째 줄`;
    v.sourcing = /해외/.test(v.sourcing) ? "해외" : /국내/.test(v.sourcing) ? "국내" : v.sourcing;
    if (v.sourcing !== "국내" && v.sourcing !== "해외") errors.push(`${line}: 구분은 국내 또는 해외로 쓰세요. (${v.sourcing || "비어 있음"})`);
    else if (!v.name) errors.push(`${line}: 업체명이 비어 있습니다.`);
    else if (!EMAIL.test(v.email)) errors.push(`${line}: ${v.name}의 이메일 형식이 맞지 않습니다. (${v.email || "비어 있음"})`);
    else vendors.push(v);
  }
  return { vendors, errors };
}
