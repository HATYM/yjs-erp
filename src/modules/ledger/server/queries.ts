import type { Db } from "@/lib/db";
import { addDays } from "@/lib/clock";
import type { DocKind, DocStatus } from "../lib";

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
