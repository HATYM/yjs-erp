import { readFileSync } from "node:fs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedAll } from "../../prisma/seed-data";
import { bootstrapAdmin } from "@/lib/auth/bootstrap";
import { listAudit, type AuditFilter } from "@/modules/audit/server/queries";
import { cancelPayment, createDocument } from "@/modules/ledger/server/services";
import { documentSchema } from "@/modules/ledger/schema";
import { app, close, owner, reset } from "./helpers";

beforeEach(reset);
afterAll(close);
const input = { name: "관리자", email: "boss@example.test", company: "용진솔루션" };

describe("첫 관리자", () => {
  it("관리자·자사 정보·감사 로그를 만들고, 두 번째 실행은 거부", async () => {
    const pw = await bootstrapAdmin(owner, input);
    expect(pw.length).toBeGreaterThanOrEqual(16);
    expect(await owner.user.findFirst()).toMatchObject({ role: "ADMIN", mustChangePassword: true, email: "boss@example.test" });
    expect(await owner.company.count()).toBe(1);
    expect(JSON.stringify(await owner.auditLog.findMany({ select: { after: true } }))).not.toContain(pw);
    await expect(bootstrapAdmin(owner, { ...input, email: "x@example.test" })).rejects.toMatchObject({ code: "EXISTS" });
  });
  it("동시에 실행해도 관리자는 한 명", async () => {
    const r = await Promise.allSettled([1, 2, 3].map((n) => bootstrapAdmin(owner, { ...input, email: `a${n}@example.test` })));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("외부 API 역할이 테이블에 접근할 수 있으면 거부", async () => {
    await expect(bootstrapAdmin(owner, input, ["yjs_app"])).rejects.toMatchObject({ code: "EXPOSED" });
    expect(await owner.user.count()).toBe(0);
  });
});

describe("외부 API 차단 마이그레이션", () => {
  it("대상 역할의 테이블·뷰·시퀀스·함수와 이후 만들 테이블의 권한을 회수한다", async () => {
    // 로컬에는 anon 역할이 없으므로 yjs_app 을 대역으로 넣어 실행하고 되돌린다.
    const sql = readFileSync("prisma/migrations/00000000000004_lock_external_api/migration.sql", "utf8").split("CREATE INDEX")[0]!
      .replace("ARRAY['anon', 'authenticated', 'service_role']", "ARRAY['yjs_app']");
    const rollback = new Error("rollback");
    const readable = `SELECT count(*)::int AS n FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind IN ('r','v') AND has_table_privilege('yjs_app', oid, 'SELECT, INSERT, UPDATE, DELETE')`;
    await expect(owner.$transaction(async (tx) => {
      await tx.$executeRawUnsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT ALL ON TABLES TO yjs_app`);
      expect((await tx.$queryRawUnsafe<{ n: number }[]>(readable))[0]!.n).toBeGreaterThan(10);
      await tx.$executeRawUnsafe(sql);
      await tx.$executeRawUnsafe(`CREATE TABLE later (id int)`);
      expect((await tx.$queryRawUnsafe<{ n: number }[]>(readable))[0]!.n).toBe(0);
      const [seq] = await tx.$queryRaw<{ ok: boolean }[]>`SELECT has_sequence_privilege('yjs_app', '"AuditLog_id_seq"', 'USAGE') AS ok`;
      expect(seq!.ok).toBe(false);
      throw rollback;
    })).rejects.toBe(rollback);
    expect(await app.document.count()).toBe(0); // 되돌린 뒤 앱 권한은 그대로
  });
});

describe("감사 로그 조회", () => {
  const f = (p: Partial<AuditFilter> = {}): AuditFilter => ({ entity: "", action: "", actor: "", from: "", to: "", target: "", page: 1, ...p });
  it("대상·작업·기간(한국 날짜)·대상 하나로 좁히고 이름을 붙인다", async () => {
    const s = await seedAll(owner);
    const ctx = { actorId: s.user.id, today: "2026-11-30" };
    const d = await createDocument(app, documentSchema.parse({ kind: "SALES", partnerId: s.partners.pB1, docDate: "2026-11-01", dueDate: "2026-12-01", lines: [{ itemName: "x", quantity: 1, unitPrice: "10" }] }), ctx);
    const p = await owner.payment.findFirstOrThrow({ where: { memo: "계약금" } });
    await cancelPayment(app, { paymentId: p.id, reason: "착오" }, ctx);
    expect((await listAudit(app, f())).rows.map((r) => [r.entity, r.action, r.target])).toEqual([["Payment", "CANCEL", "S-2611-001"], ["Document", "CREATE", d.docNo]]);
    expect((await listAudit(app, f({ action: "CANCEL" }))).count).toBe(1);
    expect((await listAudit(app, f({ target: d.id }))).count).toBe(1);
    await owner.auditLog.updateMany({ where: { entity: "Document" }, data: { at: new Date("2026-11-29T14:59:59Z") } }); // 11-29 23:59:59 KST
    await owner.auditLog.updateMany({ where: { entity: "Payment" }, data: { at: new Date("2026-11-29T15:00:00Z") } }); // 11-30 00:00 KST
    expect((await listAudit(app, f({ from: "2026-11-30", to: "2026-11-30" }))).rows.map((r) => r.entity)).toEqual(["Payment"]);
    expect((await listAudit(app, f({ to: "2026-11-29" }))).rows.map((r) => r.entity)).toEqual(["Document"]);
  });
});

describe("Supabase 의 자동 RLS", () => {
  it("RLS 가 켜져도 정책 함수로 앱 계정은 동작하고, 정책이 없으면 첫 관리자 생성이 거부된다", async () => {
    const tables = (await owner.$queryRaw<{ t: string }[]>`SELECT relname AS t FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND relname <> '_prisma_migrations'`).map((r) => r.t);
    const set = (on: boolean) => Promise.all(tables.map((t) => owner.$executeRawUnsafe(`ALTER TABLE "${t}" ${on ? "ENABLE" : "DISABLE"} ROW LEVEL SECURITY`)));
    const drop = () => Promise.all(tables.map((t) => owner.$executeRawUnsafe(`DROP POLICY IF EXISTS yjs_app_all ON "${t}"`)));
    try {
      await drop();
      await set(true);
      await expect(app.rateLimit.create({ data: { key: "k", count: 1, lastRequest: 1n } })).rejects.toThrow("42501");
      await expect(bootstrapAdmin(owner, input)).rejects.toMatchObject({ code: "RLS" });
      await owner.$executeRawUnsafe("SELECT yjs_app_policies()");
      await app.rateLimit.create({ data: { key: "k", count: 1, lastRequest: 1n } });
      expect(await app.rateLimit.count()).toBe(1);
      await bootstrapAdmin(owner, input);
      expect(await app.user.count()).toBe(1);
      await owner.$executeRawUnsafe("SELECT yjs_app_policies()"); // 두 번 불러도 안전
    } finally {
      await set(false);
      await drop();
    }
  });
});
