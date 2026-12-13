/**
 * 내부 회의록 순수 함수와 상수. React·Prisma·Next 를 import 하지 않는다.
 */
export const KINDS = ["주간", "월간", "분기", "연간", "수시"] as const;
export type Kind = (typeof KINDS)[number];
export const METHODS = ["대면", "화상", "전화"] as const;
export type Method = (typeof METHODS)[number];
export const PAGE_SIZE = 20;
export const MAX_TASKS = 50;

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] ?? "" : v ?? "");
const text = (v: string | string[] | undefined, max = 100) => one(v).trim().slice(0, max);
const date = (v: string | string[] | undefined) => (/^\d{4}-\d{2}-\d{2}$/.test(one(v)) ? one(v) : "");

/** 회의록 목록 조건. 모두 주소(searchParams)에 둔다 */
export type MeetingFilter = { from: string; to: string; kind: Kind | ""; q: string; open: boolean; page: number };

export function parseMeetingFilter(p: Params): MeetingFilter {
  return {
    from: date(p.from), to: date(p.to), kind: KINDS.find((k) => k === one(p.kind)) ?? "", q: text(p.q, 200), open: one(p.open) === "1",
    page: Math.max(1, Math.min(10_000, Math.trunc(Number(one(p.page))) || 1)),
  };
}

export function meetingHref(f: MeetingFilter, patch: Partial<MeetingFilter> = {}): string {
  const n = { ...f, ...patch };
  const q = new URLSearchParams();
  for (const k of ["from", "to", "kind", "q"] as const) if (n[k]) q.set(k, n[k]);
  if (n.open) q.set("open", "1");
  if (n.page > 1) q.set("page", String(n.page));
  const s = q.toString();
  return s ? `/meetings?${s}` : "/meetings";
}

export type EditorTask = { content: string; owner: string; dueDate: string; done: boolean };
/** 작성 화면 상태 */
export type EditorMeeting = {
  id?: string; version?: number;
  meetingDate: string; startTime: string; endTime: string; kind: Kind; method: Method; place: string; title: string;
  attendees: string; agenda: string; discussion: string; decisions: string;
  tasks: EditorTask[]; nextDate: string; nextNote: string; remark: string;
};

export const blankTask = (): EditorTask => ({ content: "", owner: "", dueDate: "", done: false });

/** 새로 쓸 때의 기본값: 오늘, 주간·대면, 로그인한 사람을 참석자로 */
export function blankMeeting(today: string, me: string): EditorMeeting {
  return {
    meetingDate: today, startTime: "", endTime: "", kind: "주간", method: "대면", place: "", title: "",
    attendees: me, agenda: "", discussion: "", decisions: "",
    tasks: [blankTask()], nextDate: "", nextNote: "", remark: "",
  };
}

/** 내용·담당자·기한이 모두 빈 할 일 줄은 저장하지 않는다 */
export const filledTasks = (tasks: EditorTask[]) => tasks.filter((t) => t.content.trim() || t.owner.trim() || t.dueDate);

/** 14:00–15:30, 14:00, 빈 값 */
export const timeRange = (start: string, end: string) => (start && end ? `${start}–${end}` : start || end);

/** 할 일 기한 판정: 완료 → 지남(기한 < 오늘) → 진행 */
export function taskState(t: { done: boolean; dueDate: string }, today: string): "done" | "late" | "open" {
  if (t.done) return "done";
  return t.dueDate && t.dueDate < today ? "late" : "open";
}

/** 인쇄 파일 이름: 2026-12-13 주간 회의록 제목 */
export const meetingFileName = (meetingDate: string, kind: string, title: string) => `${meetingDate} ${kind} 회의록 ${title}`.replace(/[\\/:*?"<>|]/g, "_");

/** 참석자 칸의 이름들(쉼표·줄바꿈으로 구분, 중복 제거) */
export function splitNames(text: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const n of text.split(/[,\n]/).map((s) => s.trim()).filter(Boolean)) {
    const k = n.toLowerCase();
    if (!seen.has(k)) { seen.add(k); out.push(n); }
  }
  return out;
}

/**
 * 참석자 체크박스를 켜거나 끈다. 목록 순서대로 앞에 두고, 직접 입력한 다른 이름은 뒤에 그대로 둔다.
 * names 가 여러 개면 '전체' 체크박스.
 */
export function toggleAttendees(text: string, names: string[], on: boolean, members: string[]): string {
  const key = (s: string) => s.trim().toLowerCase();
  const current = splitNames(text);
  const picked = new Set(current.map(key));
  for (const n of names) {
    if (on) picked.add(key(n));
    else picked.delete(key(n));
  }
  const memberKeys = new Set(members.map(key));
  const inList = members.filter((m) => picked.has(key(m)));
  const others = current.filter((n) => !memberKeys.has(key(n)) && picked.has(key(n)));
  return [...inList, ...others].join(", ");
}

/** 참석자 칸에 이 이름이 있는지 */
export const hasAttendee = (text: string, name: string) => splitNames(text).some((n) => n.toLowerCase() === name.trim().toLowerCase());
