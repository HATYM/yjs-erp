import { randomBytes } from "node:crypto";
import { appendFileSync } from "node:fs";
import "dotenv/config";
import { createUser } from "../src/lib/auth/create-user";
import { createDb } from "../src/lib/db";
import { ROLE_LABEL, ROLES } from "../src/lib/permissions";

// 로컬 개발 DB에 역할별 로그인 계정을 만든다. 비밀번호는 무작위이며 .env 에만 저장하고 화면에 출력하지 않는다.
const url = process.env.MIGRATE_DATABASE_URL;
if (!url) throw new Error("MIGRATE_DATABASE_URL 이 없습니다. scripts/setup-db.ps1 을 먼저 실행하세요.");
const { hostname, pathname } = new URL(url);
if (process.env.NODE_ENV === "production" || !["localhost", "127.0.0.1"].includes(hostname) || pathname !== "/yjs_erp_dev")
  throw new Error("개발 계정은 로컬 개발 DB(yjs_erp_dev)에서만 만들 수 있습니다.");

const append = (key: string, value: string) => {
  if (process.env[key]) return process.env[key];
  appendFileSync(".env", `${key}="${value}"\n`);
  return value;
};
append("BETTER_AUTH_SECRET", randomBytes(32).toString("hex"));
append("BETTER_AUTH_URL", "http://localhost:3000");

const db = createDb(url);
try {
  for (const role of ROLES) {
    const email = `${role.toLowerCase()}@example.test`;
    const password = append(`DEV_${role}_PASSWORD`, randomBytes(9).toString("hex"))!;
    if (await db.user.findUnique({ where: { email } })) continue;
    await createUser(db, { name: `${ROLE_LABEL[role]} (개발)`, email, role, password, mustChangePassword: false });
    console.log(`${email} 생성 · 비밀번호는 .env 의 DEV_${role}_PASSWORD`);
  }
} finally {
  await db.$disconnect();
}
