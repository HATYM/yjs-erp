import { readFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { config } from "dotenv";
import { bootstrapAdmin } from "../src/lib/auth/bootstrap";
import { createDb, remoteCa } from "../src/lib/db";
import { BusinessError } from "../src/lib/errors";
import { createUserSchema } from "../src/modules/settings/schema";

// 운영 접속 정보는 Next.js 가 자동으로 읽지 않는 .env.deploy 에서만 읽는다(로컬 실행이 운영 DB에 붙는 사고 방지).
config({ path: ".env.deploy", quiet: true, override: true });
const url = process.env.MIGRATE_DATABASE_URL;
if (!url) throw new Error(".env.deploy 에 MIGRATE_DATABASE_URL 이 없습니다. docs/DEPLOY.md 를 확인하세요.");
const ca = process.env.DATABASE_CA_FILE ? readFileSync(process.env.DATABASE_CA_FILE, "utf8") : undefined;
const clean = new URL(url);
for (const k of [...clean.searchParams.keys()]) if (k.startsWith("ssl")) clean.searchParams.delete(k);

const rl = createInterface({ input: process.stdin, output: process.stdout });
const db = createDb(clean.toString(), 1, remoteCa(clean.toString(), ca));
try {
  console.log(`대상 DB: ${clean.hostname}${clean.pathname}`);
  const company = (await rl.question("자사 상호 [용진솔루션]: ")).trim() || "용진솔루션";
  const name = await rl.question("관리자 이름: ");
  const email = await rl.question("관리자 이메일: ");
  const parsed = createUserSchema.safeParse({ name, email, role: "ADMIN" });
  if (!parsed.success) throw new BusinessError("INVALID", parsed.error.issues.map((i) => i.message).join(" "));
  if ((await rl.question(`${clean.hostname} 에 관리자 ${parsed.data.email} 을(를) 만들까요? (yes 입력): `)) !== "yes") throw new BusinessError("CANCELED", "취소했습니다.");
  const password = await bootstrapAdmin(db, { ...parsed.data, company });
  console.log(`\n임시 비밀번호: ${password}\n지금 한 번만 표시됩니다. 첫 로그인 때 새 비밀번호로 바꿔야 합니다.`);
} catch (e) {
  if (!(e instanceof BusinessError)) throw e;
  console.error(`\n${e.message}`);
  process.exitCode = 1;
} finally {
  rl.close();
  await db.$disconnect();
}
