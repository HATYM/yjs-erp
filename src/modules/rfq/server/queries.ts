import { Prisma } from "@/generated/prisma/client";
import { fromDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import { PAGE_SIZE, type RfqFilter } from "../lib";

const like = (v: string) => `%${v.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;

export type RfqRow = {
  id: string; rfqNo: string; title: string; customer: string; dueDate: string; lineCount: number; sentOk: number; sentFail: number;
  createdBy: string; creatorName: string; createdAt: Date;
};

export async function listRfqs(db: Db, f: RfqFilter) {
  const c: Prisma.Sql[] = [Prisma.sql`r."deletedAt" IS NULL`];
  for (const t of f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10))
    c.push(Prisma.sql`lower(concat_ws(' ', r."rfqNo", r.title, r.note, p.name,
      (SELECT string_agg(concat_ws(' ', l.pn, l.pn2, l."itemName", l.note), ' ') FROM "RfqLine" l WHERE l."rfqId" = r.id),
      (SELECT string_agg(s."partnerName", ' ') FROM "RfqSend" s WHERE s."rfqId" = r.id))) LIKE ${like(t)}`);
  const w = Prisma.join(c, " AND ");
  const [n] = await db.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM "Rfq" r LEFT JOIN "Partner" p ON p.id = r."customerId" WHERE ${w}`;
  const count = Number(n!.count);
  const pages = Math.max(1, Math.ceil(count / PAGE_SIZE));
  const page = Math.min(f.page, pages);
  const rows = await db.$queryRaw<RfqRow[]>`
    SELECT r.id::text, r."rfqNo", r.title, coalesce(p.name, '') AS customer, coalesce(r."dueDate"::text, '') AS "dueDate",
      (SELECT count(*)::int FROM "RfqLine" l WHERE l."rfqId" = r.id) AS "lineCount",
      (SELECT count(DISTINCT s."partnerId")::int FROM "RfqSend" s WHERE s."rfqId" = r.id AND s.ok) AS "sentOk",
      (SELECT count(*)::int FROM (SELECT DISTINCT ON (s."partnerId") s.ok FROM "RfqSend" s WHERE s."rfqId" = r.id ORDER BY s."partnerId", s."sentAt" DESC) x WHERE NOT x.ok) AS "sentFail",
      r."createdBy"::text AS "createdBy", u.name AS "creatorName", r."createdAt"
    FROM "Rfq" r LEFT JOIN "Partner" p ON p.id = r."customerId" JOIN "User" u ON u.id = r."createdBy"
    WHERE ${w}
    ORDER BY r."createdAt" DESC, r.id
    LIMIT ${PAGE_SIZE} OFFSET ${(page - 1) * PAGE_SIZE}`;
  return { rows, count, page, pages };
}

export async function getRfq(db: Db, id: string) {
  const r = await db.rfq.findFirst({
    where: { id, deletedAt: null },
    include: {
      lines: { orderBy: { seq: "asc" } }, customer: { select: { name: true } }, creator: { select: { name: true } },
      sends: { orderBy: { sentAt: "desc" }, include: { sender: { select: { name: true } } } },
    },
  });
  if (!r) return null;
  return {
    id: r.id, version: r.version, rfqNo: r.rfqNo, title: r.title, customerId: r.customerId ?? "", customer: r.customer?.name ?? "",
    dueDate: r.dueDate ? fromDbDate(r.dueDate) : "", note: r.note, createdBy: r.createdBy, creatorName: r.creator.name, createdAt: r.createdAt,
    lines: r.lines.map(({ condition, pn, pn2, itemName, quantity, note }) => ({ condition, pn, pn2, itemName, quantity, note })),
    sends: r.sends.map((s) => ({ id: s.id, partnerId: s.partnerId, partnerName: s.partnerName, email: s.email, language: s.language, ok: s.ok, error: s.error, senderName: s.sender.name, sentAt: s.sentAt.toISOString() })),
  };
}
export type RfqDetail = NonNullable<Awaited<ReturnType<typeof getRfq>>>;

/** 업체 선택 목록: 사용 중인 매입처 */
export const listVendors = (db: Db) =>
  db.partner.findMany({ where: { isPurchase: true, isActive: true }, select: { id: true, name: true, email: true, contact: true, sourcing: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
export type Vendor = Awaited<ReturnType<typeof listVendors>>[number];

/** 고객 선택 목록: 사용 중인 매출처 */
export const listCustomers = (db: Db) =>
  db.partner.findMany({ where: { isSales: true, isActive: true }, select: { id: true, name: true }, orderBy: [{ name: "asc" }, { id: "asc" }] });
