import { Prisma } from "@/generated/prisma/client";
import { fromDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import { PAGE_SIZE, type Kind, type MeetingFilter, type Method } from "../lib";

const like = (v: string) => `%${v.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

/** 목록 조건. 모두 서버(DB)에서 거른다 */
function where(f: MeetingFilter) {
  const c: Prisma.Sql[] = [Prisma.sql`m."deletedAt" IS NULL`];
  if (f.from) c.push(Prisma.sql`m."meetingDate" >= ${f.from}::date`);
  if (f.to) c.push(Prisma.sql`m."meetingDate" <= ${f.to}::date`);
  if (f.kind) c.push(Prisma.sql`m.kind = ${f.kind}`);
  if (f.open) c.push(Prisma.sql`EXISTS (SELECT 1 FROM "MeetingTask" t WHERE t."meetingId" = m.id AND NOT t.done)`);
  for (const t of f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10))
    c.push(Prisma.sql`lower(concat_ws(' ', m.title, m.kind, m.place, m.attendees, m.agenda, m.discussion, m.decisions, m."nextNote", m.remark,
      (SELECT string_agg(concat_ws(' ', t.content, t.owner), ' ') FROM "MeetingTask" t WHERE t."meetingId" = m.id))) LIKE ${like(t)}`);
  return Prisma.join(c, " AND ");
}

export type MeetingRow = {
  id: string; meetingDate: string; startTime: string; endTime: string; kind: string; method: string; title: string;
  attendees: string; taskTotal: number; taskOpen: number; createdBy: string; creatorName: string;
};

export async function listMeetings(db: Db, f: MeetingFilter) {
  const w = where(f);
  const [c] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM "Meeting" m WHERE ${w}`;
  const count = Number(c!.count);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const rows = await db.$queryRaw<MeetingRow[]>`
    SELECT m.id::text, m."meetingDate"::text AS "meetingDate", m."startTime", m."endTime", m.kind, m.method, m.title, m.attendees,
      (SELECT count(*)::int FROM "MeetingTask" t WHERE t."meetingId" = m.id) AS "taskTotal",
      (SELECT count(*)::int FROM "MeetingTask" t WHERE t."meetingId" = m.id AND NOT t.done) AS "taskOpen",
      m."createdBy"::text AS "createdBy", u.name AS "creatorName"
    FROM "Meeting" m JOIN "User" u ON u.id = m."createdBy"
    WHERE ${w}
    ORDER BY m."meetingDate" DESC, m."startTime" DESC, m."createdAt" DESC, m.id
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  return { rows, count, page, pages };
}

const dateOrEmpty = (d: Date | null) => (d ? fromDbDate(d) : "");

export async function getMeeting(db: Db, id: string) {
  const m = await db.meeting.findFirst({
    where: { id, deletedAt: null },
    include: { tasks: { orderBy: { seq: "asc" } }, creator: { select: { name: true } }, updater: { select: { name: true } } },
  });
  if (!m) return null;
  return {
    id: m.id, version: m.version, meetingDate: fromDbDate(m.meetingDate), startTime: m.startTime, endTime: m.endTime, kind: m.kind as Kind, method: m.method as Method,
    place: m.place, title: m.title, attendees: m.attendees,
    agenda: m.agenda, discussion: m.discussion, decisions: m.decisions, nextDate: dateOrEmpty(m.nextDate), nextNote: m.nextNote, remark: m.remark,
    tasks: m.tasks.map((t) => ({ content: t.content, owner: t.owner, dueDate: dateOrEmpty(t.dueDate), done: t.done })),
    createdBy: m.createdBy, creatorName: m.creator.name, updaterName: m.updater.name, createdAt: m.createdAt, updatedAt: m.updatedAt,
  };
}
export type Meeting = NonNullable<Awaited<ReturnType<typeof getMeeting>>>;

/** 참석자 체크박스 목록(순서 → 이름) */
export const listMembers = (db: Db) =>
  db.meetingMember.findMany({ select: { id: true, name: true, sortOrder: true }, orderBy: [{ sortOrder: "asc" }, { name: "asc" }] });
export type Member = Awaited<ReturnType<typeof listMembers>>[number];
