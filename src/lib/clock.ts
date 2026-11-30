const kst = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit",
});

/** 한국 시간 기준 업무일 (YYYY-MM-DD) */
export const todayKst = (now: Date = new Date()): string => kst.format(now);

/** 달력에 실제로 있는 YYYY-MM-DD 인지 검사 */
export function isDateString(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(value);
}

/** Prisma DATE 컬럼 변환 (UTC 자정) */
export const toDbDate = (value: string): Date => new Date(`${value}T00:00:00Z`);
export const fromDbDate = (value: Date): string => value.toISOString().substring(0, 10);

export function addDays(value: string, days: number): string {
  const d = toDbDate(value);
  d.setUTCDate(d.getUTCDate() + days);
  return fromDbDate(d);
}
