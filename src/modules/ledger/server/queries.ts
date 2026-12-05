import type { Db } from "@/lib/db";
import { addDays, fromDbDate } from "@/lib/clock";
import { Prisma } from "@/generated/prisma/client";
import { documentStatus, PAGE_SIZE, paidAmount, paymentRounds, type BookFilter, type DocKind, type DocStatus, type SortKey } from "../lib";

// 조회 권한(ledger.read)은 호출하는 페이지의 requirePage 가 검사한다.

export async function getDashboard(db: Db, today: string) {
  const monthStart = `${today.slice(0, 7)}-01`;
  const dueLimit = addDays(today, 30);

  const [balances, months, feed, due, partnerCount] = await Promise.all([
    db.$queryRaw<{ kind: DocKind; balance: bigint; open: number; overdue: bigint; overdueCount: number }[]>`
      SELECT kind::text AS kind,
             coalesce(sum(balance), 0)::bigint AS balance,
             (count(*) FILTER (WHERE balance > 0))::int AS open,
             coalesce(sum(balance) FILTER (WHERE s = 'OVERDUE'), 0)::bigint AS overdue,
             (count(*) FILTER (WHERE s = 'OVERDUE'))::int AS "overdueCount"
      FROM (SELECT *, document_status("totalAmount", paid, "dueDate", ${today}::date) AS s FROM document_balance) b
      GROUP BY kind`,
    db.$queryRaw<{ kind: "RECEIPT" | "DISBURSEMENT"; amount: bigint }[]>`
      SELECT kind::text AS kind, sum(amount)::bigint AS amount FROM "Payment"
      WHERE "canceledAt" IS NULL AND "payDate" >= ${monthStart}::date
        AND "payDate" < (${monthStart}::date + interval '1 month')
      GROUP BY kind`,
    db.$queryRaw<{ key: string; docId: string; docKind: DocKind; type: "DOCUMENT" | "PAYMENT"; date: string; partner: string; detail: string; amount: bigint }[]>`
      SELECT * FROM (
        SELECT 'd' || d.id AS key, d.id::text AS "docId", d.kind::text AS "docKind", 'DOCUMENT' AS type, d."docDate"::text AS date,
               p.name AS partner, l."itemName" || CASE WHEN c.n > 1 THEN ' 외 ' || (c.n - 1) || '건' ELSE '' END AS detail,
               d."totalAmount" AS amount, d."createdAt" AS at
        FROM "Document" d JOIN "Partner" p ON p.id = d."partnerId"
        JOIN "DocumentLine" l ON l."documentId" = d.id AND l.seq = 1
        JOIN LATERAL (SELECT count(*) AS n FROM "DocumentLine" x WHERE x."documentId" = d.id) c ON true
        WHERE d."deletedAt" IS NULL
        UNION ALL
        SELECT 'p' || y.id || d.id, d.id::text, d.kind::text, 'PAYMENT', y."payDate"::text, p.name,
               d."docNo" || CASE WHEN y.memo <> '' THEN ' ' || y.memo ELSE '' END, a.amount, y."createdAt"
        FROM "Payment" y JOIN "PaymentAllocation" a ON a."paymentId" = y.id
        JOIN "Document" d ON d.id = a."documentId" JOIN "Partner" p ON p.id = y."partnerId"
        WHERE y."canceledAt" IS NULL
      ) f ORDER BY date DESC, at DESC, key LIMIT 7`,
    db.$queryRaw<{ id: string; kind: DocKind; dueDate: string; partner: string; balance: bigint; status: DocStatus; total: number }[]>`
      SELECT b.id::text, b.kind::text AS kind, b."dueDate"::text AS "dueDate", p.name AS partner, b.balance,
             document_status(b."totalAmount", b.paid, b."dueDate", ${today}::date) AS status,
             (count(*) OVER ())::int AS total
      FROM document_balance b JOIN "Partner" p ON p.id = b."partnerId"
      WHERE b.balance > 0 AND b."dueDate" <= ${dueLimit}::date
      ORDER BY b."dueDate", b."docNo" LIMIT 50`,
    db.partner.count({ where: { isActive: true } }),
  ]);

  const side = (kind: DocKind) => balances.find((b) => b.kind === kind) ?? { kind, balance: 0n, open: 0, overdue: 0n, overdueCount: 0 };
  const month = (kind: "RECEIPT" | "DISBURSEMENT") => months.find((m) => m.kind === kind)?.amount ?? 0n;
  return {
    ar: side("SALES"), ap: side("PURCHASE"), receipts: month("RECEIPT"), disbursements: month("DISBURSEMENT"),
    feed, due, dueTotal: due[0]?.total ?? 0, partnerCount,
  };
}
export type Dashboard = Awaited<ReturnType<typeof getDashboard>>;

export async function getPartnerSummary(db: Db, kind: DocKind, today: string) {
  return db.$queryRaw<{ id: string; name: string; count: number; total: bigint; paid: bigint; balance: bigint; overdue: bigint; lastDocDate: string | null; lastPayDate: string | null }[]>`
    SELECT p.id::text, p.name, count(b.id)::int AS count,
           max(b."docDate")::text AS "lastDocDate",
           (SELECT max(y."payDate")::text FROM "Payment" y WHERE y."partnerId" = p.id AND y."canceledAt" IS NULL
              AND y.kind = CASE WHEN ${kind} = 'SALES' THEN 'RECEIPT'::"PaymentKind" ELSE 'DISBURSEMENT'::"PaymentKind" END) AS "lastPayDate",
           coalesce(sum(b."totalAmount"), 0)::bigint AS total, coalesce(sum(b.paid), 0)::bigint AS paid,
           coalesce(sum(b.balance), 0)::bigint AS balance,
           coalesce(sum(b.balance) FILTER (WHERE document_status(b."totalAmount", b.paid, b."dueDate", ${today}::date) = 'OVERDUE'), 0)::bigint AS overdue
    FROM "Partner" p LEFT JOIN document_balance b ON b."partnerId" = p.id AND b.kind = ${kind}::"DocKind"
    WHERE b.id IS NOT NULL OR (p."isActive" AND CASE WHEN ${kind} = 'SALES' THEN p."isSales" ELSE p."isPurchase" END)
    GROUP BY p.id, p.name ORDER BY p.name, p.id`;
}
export type PartnerSummary = Awaited<ReturnType<typeof getPartnerSummary>>;

const SORT_SQL: Record<SortKey, string> = {
  date: 'b."docDate"', no: 'b."docNo"', partner: "p.name", total: 'b."totalAmount"', balance: "b.balance", due: 'b."dueDate"',
};

export async function listDocuments(db: Db, kind: DocKind, f: BookFilter, today: string, pageSize = PAGE_SIZE) {
  const like = `%${f.q.replace(/[\\%_]/g, "\\$&")}%`;
  const where = Prisma.join([
    Prisma.sql`b.kind = ${kind}::"DocKind"`,
    ...(f.partner ? [Prisma.sql`b."partnerId" = ${f.partner}::uuid`] : []),
    ...(f.from ? [Prisma.sql`b."docDate" >= ${f.from}::date`] : []),
    ...(f.to ? [Prisma.sql`b."docDate" <= ${f.to}::date`] : []),
    ...(f.status === "unpaid" ? [Prisma.sql`b.balance > 0`]
      : f.status === "all" ? [] : [Prisma.sql`document_status(b."totalAmount", b.paid, b."dueDate", ${today}::date) = ${f.status}`]),
    ...(f.q ? [Prisma.sql`(b."docNo" ILIKE ${like} OR p.name ILIKE ${like}
      OR (${/^[\d\s-]{4,}$/.test(f.q)} AND EXISTS (SELECT 1 FROM "Document" t WHERE t.id = b.id AND t."taxInvoiceNo" LIKE ${`%${f.q.replace(/[\s-]/g, "")}%`}))
      OR EXISTS (
      SELECT 1 FROM "DocumentLine" x WHERE x."documentId" = b.id AND (x."itemName" ILIKE ${like} OR x.spec ILIKE ${like})))`] : []),
  ], " AND ");
  const dir = Prisma.raw(f.dir === "asc" ? "ASC" : "DESC");
  const [agg] = await db.$queryRaw<{ count: number }[]>`
    SELECT count(*)::int AS count FROM document_balance b JOIN "Partner" p ON p.id = b."partnerId" WHERE ${where}`;
  const count = agg?.count ?? 0;
  const pages = Math.max(1, Math.ceil(count / pageSize));
  const page = Math.min(f.page, pages);
  const rows = await db.$queryRaw<{
    id: string; docNo: string; docDate: string; dueDate: string; partner: string; item: string; taxInvoiceNo: string;
    supply: bigint; vat: bigint; total: bigint; paid: bigint; balance: bigint; payCount: number; status: DocStatus;
  }[]>`
    SELECT b.id::text, b."docNo", b."docDate"::text AS "docDate", b."dueDate"::text AS "dueDate", p.name AS partner,
           (SELECT (array_agg(x."itemName" ORDER BY x.seq))[1] || CASE WHEN count(*) > 1 THEN ' 외 ' || (count(*) - 1) || '건' ELSE '' END
              FROM "DocumentLine" x WHERE x."documentId" = b.id) AS item,
           d."taxInvoiceNo", d."supplyAmount" AS supply, d."vatAmount" AS vat,
           b."totalAmount" AS total, b.paid, b.balance, b."payCount",
           document_status(b."totalAmount", b.paid, b."dueDate", ${today}::date) AS status
    FROM document_balance b JOIN "Partner" p ON p.id = b."partnerId" JOIN "Document" d ON d.id = b.id
    WHERE ${where}
    ORDER BY ${Prisma.raw(SORT_SQL[f.sort])} ${dir}, b."docNo" ${dir}, b.id
    LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}`;
  return { rows, count, page, pages };
}
export type DocumentList = Awaited<ReturnType<typeof listDocuments>>;

export async function getDocumentDetail(db: Db, kind: DocKind, id: string, today: string) {
  const doc = await db.document.findFirst({
    where: { id, kind, deletedAt: null },
    include: {
      partner: true, creator: { select: { name: true } }, lines: { orderBy: { seq: "asc" } },
      allocations: { include: { payment: { include: {
        creator: { select: { name: true } }, canceler: { select: { name: true } },
        allocations: { include: { document: { select: { docNo: true, docDate: true } } } },
      } } } },
    },
  });
  if (!doc) return null;
  const payments = doc.allocations
    .map(({ amount, payment: p }) => ({
      id: p.id, date: fromDbDate(p.payDate), amount, method: p.method, memo: p.memo, canceled: p.canceledAt !== null,
      cancelReason: p.cancelReason, by: p.creator.name, total: p.amount,
      parts: p.allocations.map((a) => ({ documentId: a.documentId, docNo: a.document.docNo, docDate: fromDbDate(a.document.docDate), amount: a.amount.toString() })).sort((x, y) => (x.docNo < y.docNo ? -1 : 1)), canceledBy: p.canceler?.name ?? null, order: p.createdAt.toISOString() + p.id,
    }))
    .sort((a, b) => (a.date + a.order < b.date + b.order ? -1 : 1));
  const paid = paidAmount(payments);
  const dueDate = fromDbDate(doc.dueDate);
  return {
    id: doc.id, kind, docNo: doc.docNo, version: doc.version, partnerId: doc.partnerId, partner: doc.partner.name,
    docDate: fromDbDate(doc.docDate), dueDate, taxType: doc.taxType, vatRounding: doc.vatRounding,
    supply: doc.supplyAmount, vat: doc.vatAmount, total: doc.totalAmount, paid, balance: doc.totalAmount - paid,
    memo: doc.memo, taxInvoiceNo: doc.taxInvoiceNo, createdBy: doc.creator.name, lines: doc.lines,
    payments: paymentRounds(doc.totalAmount, payments), payCount: payments.filter((p) => !p.canceled).length,
    status: documentStatus(doc.totalAmount, paid, dueDate, today),
  };
}
export type DocumentDetail = NonNullable<Awaited<ReturnType<typeof getDocumentDetail>>>;

/** 전표 폼의 거래처 선택 목록. 수정 중인 전표의 거래처는 비활성이어도 포함한다 */
export const listPartnerOptions = (db: Db, kind: DocKind, includeId?: string) =>
  db.partner.findMany({
    where: { OR: [{ isActive: true, ...(kind === "SALES" ? { isSales: true } : { isPurchase: true }) }, ...(includeId ? [{ id: includeId }] : [])] },
    select: { id: true, name: true, termDays: true }, orderBy: [{ name: "asc" }, { id: "asc" }],
  });

export const getVatRounding = async (db: Db) => (await db.company.findFirstOrThrow()).vatRounding;

/** 수금·지급 등록 메뉴: 잔액이 남은 거래처 */
export async function listPartnersWithBalance(db: Db, kind: DocKind) {
  return db.$queryRaw<{ id: string; name: string; balance: bigint; count: number }[]>`
    SELECT p.id::text, p.name, sum(b.balance)::bigint AS balance, count(*)::int AS count
    FROM document_balance b JOIN "Partner" p ON p.id = b."partnerId"
    WHERE b.kind = ${kind}::"DocKind" AND b.balance > 0
    GROUP BY p.id, p.name ORDER BY p.name, p.id`;
}

/** 거래처의 잔액이 남은 전표. 배분 순서(만기 → 전표일 → 전표번호)로 정렬한다 */
export async function listOpenDocuments(db: Db, kind: DocKind, partnerId: string, today: string) {
  return db.$queryRaw<{ id: string; docNo: string; docDate: string; dueDate: string; total: bigint; paid: bigint; balance: bigint; status: DocStatus }[]>`
    SELECT b.id::text, b."docNo", b."docDate"::text AS "docDate", b."dueDate"::text AS "dueDate",
           b."totalAmount" AS total, b.paid, b.balance,
           document_status(b."totalAmount", b.paid, b."dueDate", ${today}::date) AS status
    FROM document_balance b
    WHERE b.kind = ${kind}::"DocKind" AND b."partnerId" = ${partnerId}::uuid AND b.balance > 0
    ORDER BY b."dueDate", b."docDate", b."docNo", b.id`;
}

/** 최근 수금·지급 내역(취소 포함) */
export async function listRecentPayments(db: Db, kind: DocKind, partnerId = "", limit = 30) {
  const rows = await db.payment.findMany({
    where: { kind: kind === "SALES" ? "RECEIPT" : "DISBURSEMENT", ...(partnerId && { partnerId }) },
    orderBy: [{ payDate: "desc" }, { createdAt: "desc" }], take: limit,
    include: { partner: { select: { name: true } }, creator: { select: { name: true } }, allocations: { include: { document: { select: { docNo: true, docDate: true } } } } },
  });
  return rows.map((p) => ({
    id: p.id, payDate: fromDbDate(p.payDate), partner: p.partner.name, amount: p.amount, method: p.method, memo: p.memo,
    by: p.creator.name, canceled: p.canceledAt !== null,
    docs: p.allocations.map((a) => ({ docNo: a.document.docNo, amount: a.amount })).sort((a, b) => (a.docNo < b.docNo ? -1 : 1)),
    parts: p.allocations.map((a) => ({ documentId: a.documentId, docNo: a.document.docNo, docDate: fromDbDate(a.document.docDate), amount: a.amount.toString() })).sort((x, y) => (x.docNo < y.docNo ? -1 : 1)),
  }));
}
export type RecentPayments = Awaited<ReturnType<typeof listRecentPayments>>;
