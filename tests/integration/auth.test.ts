import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, test } from "vitest";
import { z } from "zod";
import { seedAll } from "../../prisma/seed-data";
import { runAction, type ActionUser } from "@/lib/action-core";
import { createAuth } from "@/lib/auth/auth";
import { createUser } from "@/lib/auth/create-user";
import { BusinessError } from "@/lib/errors";
import { ROLES } from "@/lib/permissions";
import { getDashboard } from "@/modules/ledger";
import { documentSchema } from "@/modules/ledger/schema";
import { cancelPayment, createDocument } from "@/modules/ledger/server/services";
import { changePassword } from "@/modules/settings/server/services";
import { app, close, owner, reset } from "./helpers";

process.env.BETTER_AUTH_SECRET = "integration-test-secret-0123456789abcdef";
process.env.BETTER_AUTH_URL = "http://localhost:3000";
const auth = createAuth(app); // 제한된 앱 계정으로 동작하는지 함께 확인
const password: string = randomUUID();

const post = (path: string, body: unknown, ip = "10.0.0.1", cookie = "") =>
  auth.handler(new Request(`http://localhost:3000/api/auth${path}`, {
    method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", "x-forwarded-for": ip, cookie }, body: JSON.stringify(body),
  }));
const signIn = (email: string, pw = password) => post("/sign-in/email", { email, password: pw });
const cookieOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
const sessionOf = (cookie: string) => auth.api.getSession({ headers: new Headers({ cookie }) });

beforeEach(async () => { await reset(); await owner.rateLimit.deleteMany(); });
afterAll(close);

describe("로그인", () => {
  it("성공하면 세션이 생기고 쿠키는 HttpOnly", async () => {
    await createUser(owner, { name: "a", email: "A@example.test", role: "VIEWER", password });
    const res = await signIn("a@example.test");
    expect(res.status).toBe(200);
    expect(res.headers.getSetCookie().join()).toMatch(/HttpOnly/i);
    expect((await sessionOf(cookieOf(res)))?.user.email).toBe("a@example.test");
  });
  it("틀린 비밀번호와 없는 계정은 같은 응답", async () => {
    await createUser(owner, { name: "a", email: "a@example.test", role: "VIEWER", password });
    const [a, b] = [await signIn("a@example.test", "wrong-password"), await signIn("none@example.test")];
    expect([a.status, b.status]).toEqual([401, 401]);
    expect(await a.json()).toEqual(await b.json());
  });
  it("비활성 계정 거부, 공개 가입 거부", async () => {
    const u = await createUser(owner, { name: "a", email: "a@example.test", role: "ADMIN", password });
    await owner.user.update({ where: { id: u.id }, data: { isActive: false } });
    expect((await signIn("a@example.test")).status).toBe(403);
    expect(await owner.session.count()).toBe(0);
    expect((await post("/sign-up/email", { name: "x", email: "x@example.test", password })).ok).toBe(false);
    expect(await owner.user.count()).toBe(1);
  });
  it("로그인 시도 제한", async () => {
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await signIn("none@example.test")).status);
    expect(codes.slice(0, 10)).toEqual(Array(10).fill(401));
    expect(codes.slice(10)).toEqual([429, 429]);
  });
  it("비밀번호 변경: 현재 값 확인, 다른 기기 로그아웃, 감사 로그에 비밀번호 없음", async () => {
    const u = await createUser(owner, { name: "a", email: "a@example.test", role: "SALES", password });
    const [c1, c2] = [cookieOf(await signIn(u.email)), cookieOf(await signIn(u.email))];
    const ctx = { actorId: u.id, sessionId: (await sessionOf(c1))!.session.id };
    const next = randomUUID();
    await expect(changePassword(app, { current: "nope", next, confirm: next }, ctx)).rejects.toMatchObject({ code: "WRONG_PASSWORD" });
    await changePassword(app, { current: password, next, confirm: next }, ctx);
    expect(await sessionOf(c1)).not.toBeNull();
    expect(await sessionOf(c2)).toBeNull();
    expect((await signIn(u.email)).status).toBe(401);
    expect((await signIn(u.email, next)).status).toBe(200);
    expect((await owner.user.findUniqueOrThrow({ where: { id: u.id } })).mustChangePassword).toBe(false);
    const logs = await owner.auditLog.findMany();
    expect(logs.map((l) => l.action)).toEqual(["CHANGE_PASSWORD"]);
    expect(JSON.stringify(logs, (_k, v) => (typeof v === "bigint" ? `${v}` : v))).not.toContain(next);
  });
});

describe("서버 권한 검사", () => {
  const user = (role: ActionUser["role"], extra = {}): (() => Promise<ActionUser>) => async () =>
    ({ id: randomUUID(), role, mustChangePassword: false, sessionId: "s", ...extra });
  const schema = z.object({ n: z.number() });
  const run = (get: () => Promise<ActionUser | null>, raw: unknown = { n: 1 }) => runAction(get, "payment.write", schema, async (i) => i.n, raw);

  it("로그인하지 않으면 거부", async () => expect(await run(async () => null)).toMatchObject({ ok: false, code: "UNAUTHENTICATED" }));
  test.each(ROLES)("결제 등록 %s", async (role) =>
    expect((await run(user(role))).ok).toBe(role === "ADMIN" || role === "ACCOUNTING"));
  it("권한이 없으면 입력이 틀려도 검증 결과를 알려 주지 않고 실행하지 않는다", async () => {
    let called = false;
    const r = await runAction(user("VIEWER"), "payment.write", schema, async () => { called = true; }, { n: "x" });
    expect(r).toMatchObject({ code: "FORBIDDEN" });
    expect(called).toBe(false);
  });
  it("비밀번호 변경 전에는 업무 작업 거부", async () =>
    expect(await run(user("ADMIN", { mustChangePassword: true }))).toMatchObject({ code: "PASSWORD_CHANGE_REQUIRED" }));
  it("입력 오류와 업무 오류를 필드와 함께 돌려주고, 내부 오류는 감춘다", async () => {
    expect(await run(user("ADMIN"), { n: "x" })).toMatchObject({ code: "INVALID", fields: { n: expect.any(String) } });
    expect(await runAction(user("ADMIN"), "payment.write", schema, async () => { throw new BusinessError("E", "안내", "n"); }, { n: 1 })).toMatchObject({ code: "E", fields: { n: "안내" } });
    const log = console.error;
    console.error = () => {};
    const r = await runAction(user("ADMIN"), "payment.write", schema, async () => { throw new Error("SELECT secret"); }, { n: 1 });
    console.error = log;
    expect(JSON.stringify(r)).not.toContain("secret");
  });
  test.each([["SALES", "SALES", true], ["SALES", "PURCHASE", false], ["VIEWER", "SALES", false], ["ACCOUNTING", "PURCHASE", true]] as const)(
    "%s 역할의 %s 전표 등록 → %s", async (role, kind, ok) => {
      const s = await seedAll(owner);
      const raw = { kind, partnerId: s.partners[kind === "SALES" ? "pB1" : "pA1"], docDate: "2026-11-01", dueDate: "2026-12-01", lines: [{ itemName: "x", quantity: 1, unitPrice: "1000" }] };
      const r = await runAction(async () => ({ id: s.user.id, role, mustChangePassword: false, sessionId: "s" }),
        (i: z.output<typeof documentSchema>) => `document.create.${i.kind}` as const, documentSchema,
        async (i, c) => (await createDocument(app, i, { ...c, today: "2026-11-30" })).docNo, raw);
      expect(r.ok).toBe(ok);
      expect(await owner.document.count()).toBe(ok ? 9 : 8);
    });
});

describe("홈 지표", () => {
  it("시드 검산값과 일치", async () => {
    await seedAll(owner);
    const d = await getDashboard(app, "2026-11-30");
    expect([d.ar.balance, d.ap.balance, d.ar.overdue, d.ar.overdueCount, d.receipts, d.disbursements, d.ar.open, d.ap.open, d.partnerCount])
      .toEqual([97_120_000n, 49_440_000n, 25_000_000n, 1, 15_000_000n, 30_000_000n, 3, 3, 6]);
    expect(d.feed).toHaveLength(7);
    expect(d.feed[0]).toMatchObject({ date: "2026-11-28", type: "PAYMENT", docKind: "SALES", amount: 15_000_000n });
    // 만기 2026-12-31 은 31일 뒤라 빠진다
    expect(d.due.map((x) => [x.dueDate, x.status])).toEqual([["2026-11-15", "OVERDUE"], ["2026-11-30", "PARTIAL"], ["2026-12-05", "OPEN"], ["2026-12-10", "OPEN"], ["2026-12-20", "PARTIAL"]]);
  });
  it("취소한 수금은 지표와 최근 거래에서 빠지고, 다음 달에는 이번 달 합계가 0", async () => {
    const s = await seedAll(owner);
    const p = await owner.payment.findFirstOrThrow({ where: { memo: "계약금" } });
    await cancelPayment(app, { paymentId: p.id, reason: "x" }, { actorId: s.user.id, today: "2026-11-30" });
    const d = await getDashboard(app, "2026-11-30");
    expect([d.ar.balance, d.receipts]).toEqual([112_120_000n, 0n]);
    expect(d.feed.some((f) => f.detail.includes("계약금"))).toBe(false);
    expect((await getDashboard(app, "2026-12-01")).disbursements).toBe(0n);
  });
  it("빈 DB에서도 0으로 표시", async () => expect(await getDashboard(app, "2026-11-30")).toMatchObject({ dueTotal: 0, feed: [], receipts: 0n }));
});
