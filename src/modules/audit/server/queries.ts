import type { Prisma } from "@/generated/prisma/client";
import { addDays } from "@/lib/clock";
import type { Db } from "@/lib/db";

export type AuditFilter = { entity: string; action: string; actor: string; from: string; to: string; target: string; page: number };
export const AUDIT_PAGE = 50;
/** 한국 날짜의 0시 */
const kstStart = (date: string) => new Date(`${date}T00:00:00+09:00`);

export async function listAudit(db: Db, f: AuditFilter) {
  const where: Prisma.AuditLogWhereInput = {
    ...(f.entity && { entity: f.entity }), ...(f.action && { action: f.action }), ...(f.actor && { actorId: f.actor }), ...(f.target && { entityId: f.target }),
    ...((f.from || f.to) && { at: { ...(f.from && { gte: kstStart(f.from) }), ...(f.to && { lt: kstStart(addDays(f.to, 1)) }) } }),
  };
  const count = await db.auditLog.count({ where });
  const pages = Math.max(1, Math.ceil(count / AUDIT_PAGE));
  const page = Math.min(f.page, pages);
  const rows = await db.auditLog.findMany({ where, include: { actor: { select: { name: true } } }, orderBy: { id: "desc" }, skip: (page - 1) * AUDIT_PAGE, take: AUDIT_PAGE });
  // 감사 로그에는 id 만 있으므로 현재 이름을 찾아 붙인다.
  const ids = (e: string) => [...new Set(rows.filter((r) => r.entity === e).map((r) => r.entityId))];
  const [docs, pays, partners, users] = await Promise.all([
    db.document.findMany({ where: { id: { in: ids("Document") } }, select: { id: true, docNo: true } }),
    db.payment.findMany({ where: { id: { in: ids("Payment") } }, select: { id: true, allocations: { select: { document: { select: { docNo: true } } } } } }),
    db.partner.findMany({ where: { id: { in: ids("Partner") } }, select: { id: true, name: true } }),
    db.user.findMany({ where: { id: { in: ids("User") } }, select: { id: true, name: true } }),
  ]);
  const label = new Map<string, string>([
    ...docs.map((d) => [d.id, d.docNo] as const), ...pays.map((p) => [p.id, p.allocations.map((a) => a.document.docNo).join(", ")] as const),
    ...partners.map((p) => [p.id, p.name] as const), ...users.map((u) => [u.id, u.name] as const),
  ]);
  return { rows: rows.map((r) => ({ ...r, target: label.get(r.entityId) ?? "" })), count, page, pages };
}

export const listActors = (db: Db) => db.user.findMany({ select: { id: true, name: true }, orderBy: { name: "asc" } });
