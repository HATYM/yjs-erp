import { Prisma } from "@/generated/prisma/client";
import { fromDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import type { HistoryFilter } from "../lib";

const like = (v: string) => `%${v.toLowerCase().replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const has = (col: Prisma.Sql, v: string) => Prisma.sql`lower(${col}) LIKE ${like(v)}`;

/** 원본 납품 이력 조회와 같은 조건. 모두 서버(DB)에서 거른다 */
function where(f: HistoryFilter) {
  const c: Prisma.Sql[] = [Prisma.sql`n."deletedAt" IS NULL`];
  if (f.from) c.push(Prisma.sql`n."noteDate" >= ${f.from}::date`);
  if (f.to) c.push(Prisma.sql`n."noteDate" <= ${f.to}::date`);
  const cols = { company: '"senderCompany"', address: '"senderAddress"', sender: '"senderName"', phone: '"senderPhone"', receiver: '"receiverCompany"', dest: '"destAddress"', contact: '"receiverPhone"', method: '"method"' } as const;
  for (const [k, col] of Object.entries(cols) as [keyof typeof cols, string][]) if (f[k]) c.push(has(Prisma.raw(`n.${col}`), f[k]));
  if (f.box) c.push(Prisma.sql`n."boxCount"::text = ${f.box}`);
  if (f.person) c.push(has(Prisma.sql`n."receiverName" || ' ' || n."receiverTitle"`, f.person));
  if (f.pn || f.desc || f.qty) {
    const l: Prisma.Sql[] = [Prisma.sql`l."noteId" = n.id`];
    if (f.pn) l.push(has(Prisma.sql`l.pn`, f.pn));
    if (f.desc) l.push(has(Prisma.sql`l.description`, f.desc));
    if (f.qty) l.push(Prisma.sql`l.quantity::text = ${f.qty}`);
    c.push(Prisma.sql`EXISTS (SELECT 1 FROM "DeliveryNoteLine" l WHERE ${Prisma.join(l, " AND ")})`);
  }
  for (const t of f.q.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10))
    c.push(Prisma.sql`lower(concat_ws(' ', n."noteDate"::text, n."senderCompany", n."senderAddress", n."senderName", n."senderPhone", n.method, n."boxCount"::text,
      n."destAddress", n."receiverCompany", n."receiverName", n."receiverTitle", n."receiverPhone",
      (SELECT string_agg(concat_ws(' ', l.pn, l.description, l.quantity::text), ' ') FROM "DeliveryNoteLine" l WHERE l."noteId" = n.id))) LIKE ${like(t)}`);
  return Prisma.join(c, " AND ");
}

export type NoteRow = {
  id: string; noteDate: string; senderName: string; receiverCompany: string; receiverName: string; receiverTitle: string;
  method: string; boxCount: number; lines: { pn: string; description: string; quantity: number }[];
};

export async function listNotes(db: Db, f: HistoryFilter, highlight = "") {
  const w = where(f);
  const [totals] = await db.$queryRaw<{ count: bigint; qty: bigint | null; box: bigint | null }[]>`
    SELECT count(*) AS count, sum((SELECT sum(quantity) FROM "DeliveryNoteLine" l WHERE l."noteId" = n.id)) AS qty, sum(n."boxCount") AS box
    FROM "DeliveryNote" n WHERE ${w}`;
  const count = Number(totals!.count);
  const pages = Math.max(1, Math.ceil(count / f.size));
  const page = Math.min(f.page, pages);
  const dir = f.asc ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  // 방금 등록·수정한 건은 맨 위에 보인다(원본과 같음)
  const rows = await db.$queryRaw<(Omit<NoteRow, "lines"> & { lines: NoteRow["lines"] | null })[]>`
    SELECT n.id::text, n."noteDate"::text AS "noteDate", n."senderName", n."receiverCompany", n."receiverName", n."receiverTitle", n.method, n."boxCount",
      (SELECT json_agg(json_build_object('pn', l.pn, 'description', l.description, 'quantity', l.quantity) ORDER BY l.seq) FROM "DeliveryNoteLine" l WHERE l."noteId" = n.id) AS lines
    FROM "DeliveryNote" n WHERE ${w}
    ORDER BY (n.id::text = ${highlight}) DESC, n."noteDate" ${dir}, n."createdAt" ${dir}, n.id
    LIMIT ${f.size} OFFSET ${(page - 1) * f.size}`;
  return { rows: rows.map((r) => ({ ...r, lines: r.lines ?? [] })) as NoteRow[], count, page, pages, qty: Number(totals!.qty ?? 0), box: Number(totals!.box ?? 0) };
}

export async function getNote(db: Db, id: string) {
  const n = await db.deliveryNote.findFirst({ where: { id, deletedAt: null }, include: { lines: { orderBy: { seq: "asc" } } } });
  if (!n) return null;
  return {
    id: n.id, version: n.version, noteDate: fromDbDate(n.noteDate), companyMode: n.companyMode as "default" | "manual",
    senderCompany: n.senderCompany, senderAddress: n.senderAddress, senderName: n.senderName, senderPhone: n.senderPhone,
    method: n.method, boxCount: n.boxCount, destAddress: n.destAddress, receiverCompany: n.receiverCompany,
    receiverName: n.receiverName, receiverTitle: n.receiverTitle, receiverPhone: n.receiverPhone, cutLine: n.cutLine,
    lines: n.lines.map((l) => ({ pn: l.pn, description: l.description, quantity: l.quantity })),
  };
}
export type Note = NonNullable<Awaited<ReturnType<typeof getNote>>>;

/** 담당자 목록: 사용 중인 사용자(이름·연락처) + 납품 이력에만 있는 보내는 담당자(가장 최근 연락처) */
export async function listStaff(db: Db) {
  const users = await db.user.findMany({ where: { isActive: true, accounts: { some: { providerId: "credential" } } }, select: { name: true, phone: true }, orderBy: { name: "asc" } });
  const past = await db.$queryRaw<{ name: string; phone: string }[]>`
    SELECT name, phone FROM (
      SELECT DISTINCT ON (lower(btrim("senderName"))) btrim("senderName") AS name, "senderPhone" AS phone
      FROM "DeliveryNote" WHERE "deletedAt" IS NULL AND btrim("senderName") <> ''
      ORDER BY lower(btrim("senderName")), "noteDate" DESC, "createdAt" DESC
    ) s ORDER BY name LIMIT 500`;
  const known = new Set(users.map((u) => u.name.trim().toLowerCase()));
  return [...users.map((u) => ({ ...u, registered: true })), ...past.filter((p) => !known.has(p.name.toLowerCase())).map((p) => ({ ...p, registered: false }))];
}
export type Staff = Awaited<ReturnType<typeof listStaff>>[number];

/** 기존 수신처: 같은 (주소·회사·담당자·직함·연락처) 묶음은 가장 최근 것 하나만 */
export async function searchRecipients(db: Db, query: string) {
  const terms = query.toLowerCase().split(/\s+/).filter(Boolean).slice(0, 10);
  const cond = terms.map((t) => Prisma.sql`lower(concat_ws(' ', "destAddress", "receiverCompany", "receiverName", "receiverTitle", "receiverPhone")) LIKE ${like(t)}`);
  return db.$queryRaw<{ destAddress: string; receiverCompany: string; receiverName: string; receiverTitle: string; receiverPhone: string; noteDate: string }[]>`
    SELECT * FROM (
      SELECT DISTINCT ON (lower(btrim("destAddress")), lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")))
        "destAddress", "receiverCompany", "receiverName", "receiverTitle", "receiverPhone", "noteDate"::text AS "noteDate"
      FROM "DeliveryNote" WHERE "deletedAt" IS NULL ${cond.length ? Prisma.sql`AND ${Prisma.join(cond, " AND ")}` : Prisma.empty}
      ORDER BY lower(btrim("destAddress")), lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")), "noteDate" DESC, "createdAt" DESC
    ) r ORDER BY "noteDate" DESC LIMIT 200`;
}

/** 품목 자동완성: P/N 일치 → P/N 앞부분 일치 → 나머지 */
export function searchProducts(db: Db, query: string) {
  const q = query.trim().toLowerCase().slice(0, 200);
  if (!q) return Promise.resolve([]);
  return db.$queryRaw<{ pn: string; description: string }[]>`
    SELECT pn, description FROM "Product" WHERE lower(pn) LIKE ${like(q)} OR lower(description) LIKE ${like(q)}
    ORDER BY CASE WHEN lower(pn) = ${q} THEN 0 WHEN lower(pn) LIKE ${`${like(q).slice(1)}`} THEN 1 ELSE 2 END, pn LIMIT 30`;
}

export async function listProducts(db: Db, q: string, size: number, page: number) {
  const w = q ? Prisma.sql`WHERE lower(pn) LIKE ${like(q)} OR lower(description) LIKE ${like(q)}` : Prisma.empty;
  const [c] = await db.$queryRaw<{ total: bigint; count: bigint; auto: bigint }[]>`
    SELECT (SELECT count(*) FROM "Product") AS total, (SELECT count(*) FROM "Product" ${w}) AS count, (SELECT count(*) FROM "Product" WHERE source = '자동 등록') AS auto`;
  const count = Number(c!.count), pages = Math.max(1, Math.ceil(count / size)), p = Math.min(page, pages);
  const rows = await db.$queryRaw<{ id: string; pn: string; description: string; source: string; createdAt: Date; updatedAt: Date }[]>`
    SELECT id::text, pn, description, source, "createdAt", "updatedAt" FROM "Product" ${w} ORDER BY pn, id LIMIT ${size} OFFSET ${(p - 1) * size}`;
  return { rows, total: Number(c!.total), auto: Number(c!.auto), count, page: p, pages };
}
