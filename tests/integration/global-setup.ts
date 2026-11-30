import { execSync } from "node:child_process";

export default function setup() {
  const url = process.env.TEST_MIGRATE_DATABASE_URL;
  if (!url || !process.env.TEST_DATABASE_URL) throw new Error(".env 가 없습니다. scripts/setup-db.ps1 을 먼저 실행하세요.");
  if (!new URL(url).pathname.endsWith("_test")) throw new Error("통합 테스트는 이름이 _test 로 끝나는 DB에서만 실행합니다.");
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, MIGRATE_DATABASE_URL: url } });
}
