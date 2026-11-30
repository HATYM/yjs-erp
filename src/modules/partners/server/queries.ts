import { Prisma } from "@/generated/prisma/client";
import type { Db } from "@/lib/db";

export type PartnerFilter = { q: string; type: "" | "sales" | "purchase"; inactive: boolean };

export async function listPartners(db: Db, f: PartnerFilter) {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  const digits = f.q.replace(/[\s-]/g, "");
  const where = Prisma.join([
    f.inactive ? Prisma.sql`true` : Prisma.sql`p."isActive"`,
    ...(f.type === "sales" ? [Prisma.sql`p."isSales"`] : f.type === "purchase" ? [Prisma.sql`p."isPurchase"`] : []),
    ...(f.q ? [Prisma.sql`(p.name ILIKE ${like} OR p.contact ILIKE ${like} OR p.ceo ILIKE ${like}
      OR (${/^\d+$/.test(digits)} AND p."bizNo" LIKE ${`%${digits}%`}))`] : []),
  ], " AND ");
  return db.$queryRaw<{
    id: string; name: string; bizNo: string; contact: string; phone: string; termDays: number;
    isSales: boolean; isPurchase: boolean; isActive: boolean; ar: bigint; ap: bigint;
  }[]>`
    SELECT p.id::text, p.name, p."bizNo", p.contact, p.phone, p."termDays", p."isSales", p."isPurchase", p."isActive",
           coalesce(sum(b.balance) FILTER (WHERE b.kind = 'SALES'), 0)::bigint AS ar,
           coalesce(sum(b.balance) FILTER (WHERE b.kind = 'PURCHASE'), 0)::bigint AS ap
    FROM "Partner" p LEFT JOIN document_balance b ON b."partnerId" = p.id
    WHERE ${where} GROUP BY p.id ORDER BY p."isActive" DESC, p.name, p.id`;
}
export type PartnerList = Awaited<ReturnType<typeof listPartners>>;

export const getPartner = (db: Db, id: string) => db.partner.findUnique({ where: { id } });
