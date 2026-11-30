/**
 * 운영 DB 준비: 앱 계정 → 마이그레이션 → 첫 관리자 → Vercel 환경 변수 파일.
 * postgres 비밀번호는 실행한 사람의 터미널에서만 입력받고 저장하거나 출력하지 않는다.
 * 사용: npm run production:setup -- <project-ref> <pooler-host> <접속 주소>
 */
import { execFileSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { createInterface } from "node:readline/promises";
import pg from "pg";
import { bootstrapAdmin } from "../src/lib/auth/bootstrap";
import { createDb } from "../src/lib/db";
import { BusinessError } from "../src/lib/errors";
import { createUserSchema } from "../src/modules/settings/schema";

const CA_FILE = "supabase-ca.crt";
const OUT_FILE = ".env.vercel";

/** 평문 비밀번호가 서버 기록에 남지 않도록 SCRAM 검증값을 계산해 보낸다 */
export function scramVerifier(password: string, salt = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const hmac = (key: Buffer, text: string) => createHmac("sha256", key).update(text).digest();
  const stored = createHash("sha256").update(hmac(salted, "Client Key")).digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored}:${hmac(salted, "Server Key").toString("base64")}`;
}

/** 입력한 글자를 화면에 표시하지 않는다 */
function askHidden(label: string): Promise<string> {
  if (!process.stdin.isTTY) throw new BusinessError("TTY", "비밀번호는 터미널에서 직접 입력해야 합니다.");
  process.stdout.write(label);
  return new Promise((resolve, reject) => {
    let value = "";
    const done = (fn: () => void) => {
      process.stdin.setRawMode(false).pause().removeListener("data", onData);
      process.stdout.write("\n");
      fn();
    };
    const onData = (chunk: Buffer) => {
      for (const ch of chunk.toString("utf8")) {
        if (ch === "\r" || ch === "\n") return done(() => resolve(value));
        if (ch === "\u0003") return done(() => reject(new BusinessError("CANCELED", "취소했습니다.")));
        value = ch === "\u007f" || ch === "\b" ? value.slice(0, -1) : value + ch;
      }
    };
    process.stdin.setRawMode(true).resume().on("data", onData);
  });
}

async function main() {
  const [ref = "", host = "", appUrl = ""] = process.argv.slice(2);
  if (!/^[a-z]{20}$/.test(ref) || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) || !/^https:\/\/[a-z0-9.-]+$/.test(appUrl))
    throw new BusinessError("USAGE", "사용법: npm run production:setup -- <project-ref> <pooler-host> <https://접속주소>");
  if (!existsSync(CA_FILE)) throw new BusinessError("CA", `${CA_FILE} 이 없습니다. Supabase Database Settings 에서 인증서를 내려받아 프로젝트 폴더에 두세요.`);
  const ca = readFileSync(CA_FILE, "utf8");
  if (!ca.includes("BEGIN CERTIFICATE")) throw new BusinessError("CA", `${CA_FILE} 이 인증서 파일이 아닙니다.`);
  if (existsSync(OUT_FILE)) throw new BusinessError("EXISTS", `${OUT_FILE} 이 이미 있습니다. Vercel 에 넣었다면 지우고 다시 실행하세요.`);

  console.log(`대상: ${host} / 프로젝트 ${ref}\n접속 주소: ${appUrl}\n`);
  const password = await askHidden("Supabase DB 비밀번호 (화면에 표시되지 않음): ");
  const ssl = { ca, rejectUnauthorized: true };
  const client = new pg.Client({ host, port: 5432, user: `postgres.${ref}`, database: "postgres", password, ssl });
  await client.connect();
  const appPassword = randomBytes(24).toString("hex");
  try {
    console.log("1/4 DB 접속 확인 (인증서 검증됨)");
    const tables = await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app'");
    if (tables.rows[0].n > 0 && !role.rowCount)
      throw new BusinessError("ORDER", "앱 계정보다 테이블이 먼저 만들어져 있습니다. docs/DEPLOY.md 의 문제 해결을 확인하세요.");
    if (!role.rowCount) await client.query("CREATE ROLE yjs_app LOGIN NOCREATEDB NOCREATEROLE");
    await client.query(`ALTER ROLE yjs_app PASSWORD '${scramVerifier(appPassword)}'`);
    console.log("2/4 앱 계정 yjs_app 준비");
  } finally {
    await client.end();
  }

  const cert = path.resolve(CA_FILE).replaceAll("\\", "/");
  const base = `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${host}:5432/postgres`;
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, MIGRATE_DATABASE_URL: `${base}?sslmode=require&sslaccept=strict&sslcert=${encodeURIComponent(cert)}` },
    });
  } catch (e) {
    const out = `${(e as { stdout?: Buffer }).stdout ?? ""}${(e as { stderr?: Buffer }).stderr ?? ""}`;
    throw new BusinessError("MIGRATE", `마이그레이션 실패:\n${out.replaceAll(password, "***").replaceAll(encodeURIComponent(password), "***").slice(-1500)}`);
  }
  console.log("3/4 마이그레이션 적용");

  const owner = createDb(base, 1, ca);
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  try {
    if (await owner.user.count({ where: { accounts: { some: {} } } })) {
      console.log("4/4 관리자가 이미 있어 건너뜁니다.");
    } else {
      const name = await rl.question("관리자 이름: ");
      const email = await rl.question("관리자 이메일: ");
      const parsed = createUserSchema.safeParse({ name, email, role: "ADMIN" });
      if (!parsed.success) throw new BusinessError("INVALID", parsed.error.issues.map((i) => i.message).join(" "));
      const temp = await bootstrapAdmin(owner, { ...parsed.data, company: "용진솔루션" });
      console.log(`4/4 관리자 생성\n\n   임시 비밀번호: ${temp}\n\n지금 한 번만 표시됩니다. 적어 두었으면 Enter 를 누르세요. 화면에서 지웁니다.`);
      await rl.question("");
      process.stdout.write("\x1b[2J\x1b[3J\x1b[H");
    }
  } finally {
    rl.close();
    await owner.$disconnect();
  }

  const app = createDb(`postgresql://yjs_app.${ref}:${appPassword}@${host}:6543/postgres`, 1, ca);
  try {
    await app.document.count();
    await app.auditLog.deleteMany({ where: { id: -1n } }).then(
      () => { throw new BusinessError("GRANT", "앱 계정이 감사 로그를 지울 수 있습니다. 배포를 멈추고 권한을 확인하세요."); },
      (e) => { if (!String(e).includes("42501")) throw e; },
    );
  } finally {
    await app.$disconnect();
  }
  console.log("앱 계정 접속과 권한 확인 (Transaction pooler, 인증서 검증됨)");

  writeFileSync(OUT_FILE, [
    `DATABASE_URL="postgresql://yjs_app.${ref}:${appPassword}@${host}:6543/postgres"`,
    `DATABASE_CA_CERT="${ca.trim().replace(/\r?\n/g, "\\n")}"`,
    `DB_POOL_MAX="5"`,
    `BETTER_AUTH_SECRET="${randomBytes(32).toString("hex")}"`,
    `BETTER_AUTH_URL="${appUrl}"`, "",
  ].join("\n"), { mode: 0o600 });
  console.log(`\n완료. ${OUT_FILE} 의 내용을 Vercel 환경 변수(Production 만)에 붙여 넣고, 넣은 뒤 파일을 지우세요.`);
}

if (process.argv[1]?.endsWith("setup-production.ts"))
  main().catch((e) => {
    console.error(`\n${e instanceof BusinessError ? e.message : `오류: ${(e as { code?: string }).code ?? ""} ${(e as Error).message}`}`);
    process.exit(1);
  });
