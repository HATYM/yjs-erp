/**
 * 납품확인서 순수 함수와 상수. React·Prisma·Next 를 import 하지 않는다.
 * NAS 납품확인서 시스템(http://192.168.50.10:8002)을 옮겨 온 모듈이다.
 */
export const DEFAULT_SENDER = { company: "주식회사 용진솔루션", address: "서울시 송파구 법원로8길 8, 1302호 (문정역 2차 SK V1)" } as const;
export const METHODS = ["퀵(오토바이)", "퀵(다마스)", "용달", "택배", "화물택배"] as const;
export const PAGE_SIZES = [20, 50, 100] as const;
export const PRODUCT_PAGE_SIZES = [50, 100, 200] as const;
/** 원본 엑셀 양식은 제품 3줄까지만 칸이 있다 */
export const EXCEL_MAX_LINES = 3;
export const MAX_LINES = 100;

export type NoteLine = { pn: string; description: string; quantity: number };

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const text = (v: string | string[] | undefined, max = 100) => one(v).trim().slice(0, max);
const date = (v: string | string[] | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(one(v)) ? one(v) : "");

/** 납품 이력 조회 조건. 원본의 기본 조건(기간·담당자·배송 방법)과 상세 조건을 모두 주소에 둔다 */
export const ADVANCED_FILTERS = [
  ["company", "보내는 회사"], ["address", "보내는 주소"], ["phone", "보내는 연락처"], ["receiver", "받는 회사"],
  ["person", "받는 사람 / 직함"], ["dest", "받는 주소"], ["contact", "받는 연락처"], ["pn", "SKU (P/N)"],
  ["desc", "Description"], ["qty", "제품 수량"], ["box", "BOX 수량"],
] as const;
export type AdvancedKey = (typeof ADVANCED_FILTERS)[number][0];
export type HistoryFilter = { from: string; to: string; sender: string; method: string; q: string; asc: boolean; size: number; page: number; adv: boolean } & Record<AdvancedKey, string>;

export function parseHistoryFilter(p: Record<string, string | string[] | undefined>): HistoryFilter {
  const size = Number(one(p.size));
  const method = text(p.method);
  return {
    from: date(p.from), to: date(p.to), sender: text(p.sender, 50), method: (METHODS as readonly string[]).includes(method) ? method : "",
    q: text(p.q, 200), asc: one(p.sort) === "asc", adv: one(p.adv) === "1",
    size: (PAGE_SIZES as readonly number[]).includes(size) ? size : 20,
    page: Math.max(1, Math.min(10_000, Math.trunc(Number(one(p.page))) || 1)),
    ...(Object.fromEntries(ADVANCED_FILTERS.map(([k]) => [k, text(p[k])])) as Record<AdvancedKey, string>),
  };
}

export function historyHref(f: HistoryFilter, patch: Partial<HistoryFilter> = {}): string {
  const n = { ...f, ...patch };
  const q = new URLSearchParams();
  for (const k of ["from", "to", "sender", "method", "q", ...ADVANCED_FILTERS.map(([key]) => key)] as const) if (n[k]) q.set(k, n[k]);
  if (n.asc) q.set("sort", "asc");
  if (n.adv) q.set("adv", "1");
  if (n.size !== 20) q.set("size", String(n.size));
  if (n.page > 1) q.set("page", String(n.page));
  const s = q.toString();
  return s ? `/delivery/history?${s}` : "/delivery/history";
}

/** 원본의 '받는 사람' 표기: 담당자 직함 연락처 */
export const receiverLine = (n: { receiverName: string; receiverTitle: string; receiverPhone: string }) =>
  [n.receiverName, n.receiverTitle, n.receiverPhone].join(" ").trim();
export const senderLine = (n: { senderCompany: string; senderName: string; senderPhone: string }) =>
  [n.senderCompany, n.senderName, n.senderPhone].join("  ").trim();

/** 엑셀·인쇄 파일 이름: 2026-12-11 납품확인서 받는회사 */
export const noteFileName = (noteDate: string, receiver: string) => `${noteDate} 납품확인서 ${receiver}`.replace(/[\\/:*?"<>|]/g, "_");

export const PAPER_SIZES = ["A4", "A5"] as const;
export type PaperSize = (typeof PAPER_SIZES)[number];

export type PaperData = {
  noteDate: string; senderCompany: string; senderAddress: string; senderName: string; senderPhone: string; method: string; boxCount: string;
  destAddress: string; receiverCompany: string; receiverName: string; receiverTitle: string; receiverPhone: string; cutLine: boolean;
  paperSize: PaperSize; caution: boolean;
  lines: { pn: string; description: string; remark: string; quantity: string }[];
};
/** 작성 화면 상태(숫자도 입력 중인 문자열로 둔다) */
export type EditorNote = PaperData & { id?: string; version?: number; companyMode: "default" | "manual" };

/** 새로 쓸 때의 기본값: 회사 기본값, 로그인한 사람을 담당자로 */
export function blankNote(today: string, me: { name: string; phone: string }): EditorNote {
  return {
    noteDate: today, companyMode: "default", senderCompany: DEFAULT_SENDER.company, senderAddress: DEFAULT_SENDER.address,
    senderName: me.name, senderPhone: me.phone, method: METHODS[0], boxCount: "1",
    destAddress: "", receiverCompany: "", receiverName: "", receiverTitle: "", receiverPhone: "", cutLine: true, paperSize: "A4", caution: true,
    lines: [{ pn: "", description: "", remark: "", quantity: "1" }],
  };
}

/** 엑셀 양식 머리글(올리기도 이 이름으로 찾는다) */
export const PRODUCT_HEADERS = { pn: "SKU(P/N)", description: "Description" } as const;
/** 숫자만 남겨 하이픈을 붙인다: 010-1234-5678, 02-123-4567, 031-123-4567 */
export function formatPhone(v: string) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  const n = d.startsWith("02") ? 2 : 3;
  const head = d.slice(0, n), rest = d.slice(n);
  if (!rest) return head;
  const mid = d.startsWith("010") || rest.length >= 8 ? 4 : 3;
  return rest.length <= mid ? `${head}-${rest}` : `${head}-${rest.slice(0, mid)}-${rest.slice(mid)}`;
}
export const PHONE_RE = /^0\d{1,2}-\d{3,4}-\d{4}$/;
export const PHONE_PREFIX = "010-";

export const LINE_HEADERS = { pn: "SKU(P/N)", description: "Description", remark: "비고/Serial Number", quantity: "수량" } as const;
export const CONTACT_HEADERS = { company: "회사명", address: "주소", name: "담당자", title: "직함", phone: "연락처" } as const;
export const CONTACT_PAGE_SIZES = [50, 100, 200] as const;
