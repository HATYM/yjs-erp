import "dotenv/config";
import { createDb } from "../src/lib/db";
import { seedAll } from "./seed-data";

// 개발 DB에서만 실행한다.
const url = process.env.MIGRATE_DATABASE_URL;
if (!url) throw new Error("MIGRATE_DATABASE_URL 이 없습니다. scripts/setup-db.ps1 을 먼저 실행하세요.");
const { hostname, pathname } = new URL(url);
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(hostname) || pathname !== "/yjs_erp_dev")
  throw new Error("시드는 로컬 개발 DB(yjs_erp_dev)에서만 실행할 수 있습니다.");

const db = createDb(url);
try {
  if (await db.partner.count()) {
    console.log("이미 데이터가 있어 시드를 건너뜁니다.");
  } else {
    await seedAll(db);
    const rows = await db.$queryRaw<{ kind: string; balance: bigint }[]>`
      SELECT kind::text, sum(balance)::bigint AS balance FROM document_balance GROUP BY kind ORDER BY 1`;
    for (const r of rows) console.log(r.kind === "SALES" ? "미수채권" : "미지급금", r.balance.toLocaleString("ko-KR"), "원");
  }
} finally {
  await db.$disconnect();
}
