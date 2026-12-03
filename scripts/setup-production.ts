/**
 * 운영 DB 준비: 앱 계정 → 마이그레이션 → 첫 관리자 → Vercel 환경 변수 파일.
 * scripts/setup-production.ps1 의 입력 창이 표준 입력으로 값을 넘긴다. 비밀값은 저장하거나 기록하지 않는다.
 * 다시 실행해도 안전하다: 이미 끝난 단계는 건너뛰고 앱 계정 비밀번호만 새로 정한다.
 */
import { execFileSync } from "node:child_process";
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { hashPassword } from "better-auth/crypto";
import pg from "pg";
import { bootstrapAdmin } from "../src/lib/auth/bootstrap";
import { createDb, type Db } from "../src/lib/db";
import { BusinessError } from "../src/lib/errors";
import { createUserSchema } from "../src/modules/settings/schema";
import { cleanInput, explain, redact } from "./setup-safety";

const CA_FILE = "supabase-ca.crt";
const OUT_FILE = ".env.vercel";
const LOG_FILE = "setup-production.log";
const secrets = new Set<string>();
let step = "시작";

/** 평문 비밀번호가 서버 기록에 남지 않도록 SCRAM 검증값을 계산해 보낸다 */
export function scramVerifier(password: string, salt = randomBytes(16), iterations = 4096): string {
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const hmac = (key: Buffer, text: string) => createHmac("sha256", key).update(text).digest();
  const stored = createHash("sha256").update(hmac(salted, "Client Key")).digest("base64");
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${stored}:${hmac(salted, "Server Key").toString("base64")}`;
}

/**
 * 첫 관리자를 만든다. 이미 만들었지만 한 번도 로그인하지 않았다면(임시 비밀번호를 놓친 경우)
 * 이메일이 같을 때만 임시 비밀번호를 다시 발급한다. 그 밖에는 null.
 */
export async function ensureAdmin(db: Db, admin: { name: string; email: string }): Promise<string | null> {
  const users = await db.user.findMany({ where: { accounts: { some: {} } }, include: { _count: { select: { sessions: true } } } });
  if (!users.length) return bootstrapAdmin(db, { ...admin, company: "용진솔루션" });
  const [only] = users;
  if (users.length > 1 || !only?.mustChangePassword || only._count.sessions || only.email !== admin.email) return null;
  const password = randomBytes(12).toString("base64url");
  const hash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    await tx.account.updateMany({ where: { userId: only.id, providerId: "credential" }, data: { password: hash } });
    await tx.auditLog.create({ data: { actorId: only.id, action: "RESET_PASSWORD", entity: "User", entityId: only.id } });
  });
  return password;
}

/**
 * 관리자 임시 비밀번호를 다시 발급한다. DB 소유자 비밀번호를 아는 사람만 실행할 수 있다.
 * 새 비밀번호는 첫 로그인 때 바꿔야 하고, 기존 로그인은 모두 끊는다. 감사 로그에 남긴다.
 */
export async function reissueAdmin(db: Db, email: string): Promise<string> {
  const target = await db.user.findFirst({ where: { email: email.trim().toLowerCase(), role: "ADMIN", accounts: { some: { providerId: "credential" } } } });
  if (!target) {
    const admins = await db.user.findMany({ where: { role: "ADMIN", accounts: { some: { providerId: "credential" } } }, select: { email: true, isActive: true }, orderBy: { email: "asc" } });
    throw new BusinessError("NO_ADMIN", admins.length
      ? `그 이메일의 관리자가 없습니다. 등록된 관리자: ${admins.map((a) => a.email + (a.isActive ? "" : " (사용 중지)")).join(", ")}`
      : "등록된 관리자가 없습니다. 처음 설치 모드로 관리자를 만드세요.");
  }
  if (!target.isActive) throw new BusinessError("INACTIVE", "사용이 중지된 관리자입니다. 다른 관리자에게 다시 사용하도록 요청하세요.");
  const password = randomBytes(12).toString("base64url");
  const hash = await hashPassword(password);
  await db.$transaction(async (tx) => {
    await tx.account.updateMany({ where: { userId: target.id, providerId: "credential" }, data: { password: hash } });
    await tx.user.update({ where: { id: target.id }, data: { mustChangePassword: true } });
    await tx.session.deleteMany({ where: { userId: target.id } });
    await tx.auditLog.create({ data: { actorId: target.id, action: "RESET_PASSWORD", entity: "User", entityId: target.id, after: { via: "setup-production" } } });
  });
  return password;
}

const emit = (type: "step" | "temp" | "done" | "error", text: string) => process.stdout.write(`${JSON.stringify({ type, text })}\n`);

async function main() {
  const input = JSON.parse(readFileSync(0, "utf8").replace(/^﻿/, "")) as Record<string, string>;
  const [ref = "", host = "", appUrl = ""] = [input.ref, input.host, input.appUrl];
  const migrateOnly = input.migrateOnly === "yes";
  const resetAdmin = input.mode === "reset-admin";
  const password = cleanInput(input.password ?? "");
  secrets.add(password);
  if (!/^[a-z]{20}$/.test(ref) || !/^[a-z0-9-]+\.pooler\.supabase\.com$/.test(host) || !/^https:\/\/[a-z0-9.-]+$/.test(appUrl))
    throw new BusinessError("USAGE", "프로젝트 번호, Pooler 주소, 접속 주소를 확인하세요.");
  const admin = createUserSchema.safeParse({ name: input.name ?? "", email: input.email ?? "", role: "ADMIN" });
  if (resetAdmin && !admin.data?.email && !/@/.test(input.email ?? "")) throw new BusinessError("INVALID", "관리자 이메일을 입력하세요.");
  if (!migrateOnly && !resetAdmin && !admin.success) throw new BusinessError("INVALID", admin.error.issues.map((i) => i.message).join(" "));
  if (!password) throw new BusinessError("EMPTY", "DB 비밀번호를 입력하세요.");
  if (!existsSync(CA_FILE)) throw new BusinessError("CA", `${CA_FILE} 이 없습니다. Supabase Database Settings 에서 인증서를 내려받아 프로젝트 폴더에 두세요.`);
  const ca = readFileSync(CA_FILE, "utf8");
  if (!ca.includes("BEGIN CERTIFICATE")) throw new BusinessError("CA", `${CA_FILE} 이 인증서 파일이 아닙니다.`);
  if (!migrateOnly && !resetAdmin && existsSync(OUT_FILE)) throw new BusinessError("EXISTS", `${OUT_FILE} 이 이미 있습니다. Vercel 에 넣었다면 지우고 다시 실행하세요.`);

  step = "DB 접속";
  const client = new pg.Client({ host, port: 5432, user: `postgres.${ref}`, database: "postgres", password, ssl: { ca, rejectUnauthorized: true }, connectionTimeoutMillis: 20_000 });
  await client.connect();
  emit("step", "1/4 DB 접속 확인 (인증서 검증됨)");
  if (resetAdmin) {
    await client.end();
    step = "임시 비밀번호 재발급";
    const owner = createDb(`postgresql://postgres.${ref}:${encodeURIComponent(password)}@${host}:5432/postgres`, 1, ca);
    try {
      const temp = await reissueAdmin(owner, input.email ?? "");
      secrets.add(temp);
      emit("temp", temp);
      emit("step", "2/2 임시 비밀번호를 새로 발급했습니다. 이전 비밀번호와 로그인은 더 이상 쓸 수 없습니다.");
    } finally {
      await owner.$disconnect();
    }
    emit("done", "완료");
    rmSync(LOG_FILE, { force: true });
    return;
  }
  const appPassword = randomBytes(24).toString("hex");
  secrets.add(appPassword);
  if (migrateOnly) {
    await client.end();
    emit("step", "2/4 앱 계정은 그대로 둡니다 (마이그레이션만)");
  } else try {
    step = "앱 계정 만들기";
    const tables = await client.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname = 'public'");
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app'");
    if (tables.rows[0].n > 0 && !role.rowCount)
      throw new BusinessError("ORDER", "앱 계정보다 테이블이 먼저 만들어져 있습니다. docs/DEPLOY.md 의 문제 해결을 확인하세요.");
    if (!role.rowCount) await client.query("CREATE ROLE yjs_app LOGIN NOCREATEDB NOCREATEROLE");
    await client.query(`ALTER ROLE yjs_app PASSWORD '${scramVerifier(appPassword)}'`);
  } finally {
    await client.end();
  }
  if (!migrateOnly) emit("step", "2/4 앱 계정 준비");

  step = "마이그레이션";
  const cert = path.resolve(CA_FILE).replaceAll("\\", "/");
  const base = `postgresql://postgres.${ref}:${encodeURIComponent(password)}@${host}:5432/postgres`;
  try {
    execFileSync(process.execPath, ["node_modules/prisma/build/index.js", "migrate", "deploy"], {
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, MIGRATE_DATABASE_URL: `${base}?sslmode=require&sslaccept=strict&sslcert=${encodeURIComponent(cert)}` },
    });
  } catch (e) {
    const out = `${(e as { stdout?: Buffer }).stdout ?? ""}${(e as { stderr?: Buffer }).stderr ?? ""}`;
    throw new BusinessError("MIGRATE", `마이그레이션 실패: ${redact(out, secrets).slice(-1500)}`);
  }
  emit("step", "3/4 마이그레이션 적용");

  step = "첫 관리자";
  const owner = createDb(base, 1, ca);
  try {
    if (migrateOnly) {
      const blocked = await owner.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relrowsecurity AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND 'yjs_app' = ANY(p.roles))`;
      if (blocked[0]?.n) throw new BusinessError("RLS", `앱 계정 정책이 없는 테이블이 ${blocked[0].n}개 있습니다.`);
      const counts = await owner.$queryRaw<{ users: number; tables: number }[]>`SELECT (SELECT count(*)::int FROM "User") AS users, (SELECT count(*)::int FROM pg_tables WHERE schemaname = 'public') AS tables`;
      emit("step", `4/4 정책 확인 (테이블 ${counts[0]?.tables}개, 사용자 ${counts[0]?.users}명)`);
      emit("done", "완료");
      rmSync(LOG_FILE, { force: true });
      return;
    }
    const temp = await ensureAdmin(owner, admin.data!);
    if (temp) { secrets.add(temp); emit("temp", temp); }
    emit("step", temp ? "4/4 관리자 준비" : "4/4 이미 사용 중인 관리자가 있어 건너뜀");
  } finally {
    await owner.$disconnect();
  }

  step = "앱 계정 권한 확인";
  const app = createDb(`postgresql://yjs_app.${ref}:${appPassword}@${host}:6543/postgres`, 1, ca);
  try {
    // 방금 정한 비밀번호가 Pooler 에 반영될 때까지 잠시 기다린다.
    for (let i = 0; ; i++) {
      try { await app.document.count(); break; } catch (e) {
        if (i >= 5) throw e;
        await new Promise((r) => setTimeout(r, 5000));
      }
    }
    await app.auditLog.deleteMany({ where: { id: -1n } }).then(
      () => { throw new BusinessError("GRANT", "앱 계정이 감사 로그를 지울 수 있습니다. 배포를 멈추고 권한을 확인하세요."); },
      (e) => { if (!String(e).includes("42501")) throw e; },
    );
  } finally {
    await app.$disconnect();
  }
  emit("step", "앱 계정 접속과 권한 확인");

  step = "설정 파일 저장";
  writeFileSync(OUT_FILE, [
    `DATABASE_URL="postgresql://yjs_app.${ref}:${appPassword}@${host}:6543/postgres"`,
    `DATABASE_CA_CERT="${ca.trim().replace(/\r?\n/g, "\\n")}"`,
    `DB_POOL_MAX="5"`,
    `BETTER_AUTH_SECRET="${randomBytes(32).toString("hex")}"`,
    `BETTER_AUTH_URL="${appUrl}"`, "",
  ].join("\n"), { mode: 0o600 });
  rmSync(LOG_FILE, { force: true });
  emit("done", "완료");
}

if (process.argv[1]?.endsWith("setup-production.ts"))
  main().catch((e) => {
    const code = String((e as { code?: string }).code ?? "");
    const message = redact(String((e as Error).message ?? e), secrets);
    const hint = explain(code, message);
    emit("error", [`[${step}] ${e instanceof BusinessError ? message : `오류 ${code} ${message}`}`, hint].filter(Boolean).join("\n"));
    // 비밀값을 지운 기록. *.log 라서 Git 에서 제외된다.
    writeFileSync(LOG_FILE, [new Date().toISOString(), `step=${step}`, `code=${code}`, message.slice(0, 2000), ""].join("\n"));
    process.exitCode = 1;
  });
