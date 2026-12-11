import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, test } from "vitest";
import { seedAll } from "../../prisma/seed-data";
import { createUser } from "@/lib/auth/create-user";
import { parseBookFilter } from "@/modules/ledger/lib";
import { combinedSheet, documentSheet, statementSheet } from "@/modules/ledger/io/reports";
import { getPartnerSummary, listDocuments } from "@/modules/ledger/server/queries";
import { cancelPayment, registerPayment } from "@/modules/ledger/server/services";
import { getCombinedStatement, getStatement } from "@/modules/ledger/server/statement";
import { createPartnerSchema, updatePartnerSchema } from "@/modules/partners/schema";
import { listPartners } from "@/modules/partners/server/queries";
import { createPartner, updatePartner } from "@/modules/partners/server/services";
import { addUser, listUsers, resetPassword, updateCompany, updateUser } from "@/modules/settings/server/admin";
import { app, close, owner, reset } from "./helpers";

const today = "2026-11-30";
let s: Awaited<ReturnType<typeof seedAll>>;
let ctx: { actorId: string; today: string };
beforeEach(async () => { await reset(); s = await seedAll(owner); ctx = { actorId: s.user.id, today }; });
afterAll(close);

const base = { name: "새 거래처", bizNo: "123-45-67891", ceo: "", contact: "", phone: "", email: "", address: "", memo: "", isSales: true, isPurchase: false, isActive: true, termDays: 45 };
const make = (extra = {}) => createPartner(app, createPartnerSchema.parse({ ...base, ...extra }), ctx);
const edit = async (id: string, extra = {}) => {
  const p = await owner.partner.findUniqueOrThrow({ where: { id } });
  return updatePartner(app, updatePartnerSchema.parse({ ...p, ...extra }), ctx);
};

describe("거래처", () => {
  it("등록, 사업자번호 중복 거부(하이픈 유무 무관)", async () => {
    expect(await make()).toMatchObject({ bizNo: "1234567891", termDays: 45 });
    await expect(make({ bizNo: "1234567891" })).rejects.toMatchObject({ code: "DUPLICATE_BIZNO" });
    await expect(make({ bizNo: "214-81-00001" })).rejects.toThrow("대한스토리지(주)");
  });
  it("동시에 같은 번호를 등록하면 한 건만 성공하고 안내 문구로 거부", async () => {
    const r = await Promise.allSettled(Array.from({ length: 5 }, () => make()));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    for (const x of r) if (x.status === "rejected") expect(x.reason.code).toBe("DUPLICATE_BIZNO");
  });
  it("전표가 있는 유형은 해제 불가, 겸업 추가와 비활성은 가능, 감사 로그", async () => {
    const id = s.partners.pA1!;
    await expect(edit(id, { isPurchase: false, isSales: true })).rejects.toMatchObject({ code: "TYPE_IN_USE" });
    await edit(id, { isSales: true });
    await edit(id, { isActive: false });
    const [log] = await owner.auditLog.findMany();
    expect(log).toMatchObject({ action: "UPDATE", entity: "Partner", before: { isSales: false }, after: { isSales: true } });
    // 비활성이어도 잔액이 있으면 미지급금 요약에 남는다
    expect((await getPartnerSummary(app, "PURCHASE", today)).find((p) => p.id === id)?.balance).toBe(14_000_000n);
    expect((await listPartners(app, { q: "", type: "", inactive: false })).some((p) => p.id === id)).toBe(false);
  });
  it("오래된 화면에서 저장하면 거부", async () => {
    await edit(s.partners.pA1!, { memo: "1" });
    await expect(edit(s.partners.pA1!, { memo: "2", version: 1 })).rejects.toMatchObject({ code: "CONFLICT" });
  });
  test.each([["스토리지", 1], ["214-81", 1], ["21481", 1], ["박성훈", 1], ["%", 0], ["", 6]])("검색 %s → %s곳", async (q, n) =>
    expect(await listPartners(app, { q, type: "", inactive: false })).toHaveLength(n));
});

describe("거래처 원장", () => {
  it("완료 기준 8: 모든 거래처의 기말 잔액 = 요약 잔액 = 거래처 목록 잔액", async () => {
    await registerPayment(app, { documentId: s.docs.d6!.id, amount: 1234n, payDate: today, method: "OFFSET", memo: "", idempotencyKey: randomUUID() }, ctx);
    const p = await owner.payment.findFirstOrThrow({ where: { memo: "계약금" } });
    await cancelPayment(app, { paymentId: p.id, reason: "x" }, ctx);
    const partners = await listPartners(app, { q: "", type: "", inactive: true });
    for (const kind of ["SALES", "PURCHASE"] as const)
      for (const row of await getPartnerSummary(app, kind, today)) {
        const st = await getStatement(app, row.id, kind);
        expect([st.closing, st.increase, st.decrease]).toEqual([row.balance, row.total, row.paid]);
        expect(partners.find((x) => x.id === row.id)![kind === "SALES" ? "ar" : "ap"]).toBe(row.balance);
      }
  });
  it("기간을 나눠도 앞 기간의 기말 = 다음 기간의 기초", async () => {
    const id = s.partners.pB1!;
    const a = await getStatement(app, id, "SALES", "", "2026-10-29"), b = await getStatement(app, id, "SALES", "2026-10-30", "");
    expect([a.closing, b.opening, b.closing]).toEqual([55_000_000n, 55_000_000n, 25_000_000n]);
    expect(b.rows.map((r) => r.desc)).toEqual(["수금 (계좌이체) · S-2610-001 선금"]);
  });
  it("겸업 거래처의 미수와 미지급은 섞이지 않는다", async () => {
    await edit(s.partners.pA1!, { isSales: true });
    expect((await getStatement(app, s.partners.pA1!, "SALES")).closing).toBe(0n);
    expect((await getStatement(app, s.partners.pA1!, "PURCHASE")).closing).toBe(14_000_000n);
  });
  it("엑셀 합계가 화면 값과 같다", async () => {
    const list = await listDocuments(app, "SALES", parseBookFilter({}, () => false), today, 20_000);
    const a = documentSheet("SALES", list.rows, today, "");
    expect(a.footer?.slice(5, 10)).toEqual([137_600_000n, 13_760_000n, 151_360_000n, 54_240_000n, 97_120_000n]);
    const st = await getStatement(app, s.partners.pB1!, "SALES");
    const b = statementSheet("SALES", { name: "한빛", bizNo: "" }, st, "전체", today);
    expect(b.footer?.slice(4)).toEqual([64_240_000n, 39_240_000n, 25_000_000n]);
    expect((b.footer![2] as bigint) + (b.footer![3] as bigint)).toBe(64_240_000n);
    const c = combinedSheet({ name: "한빛", bizNo: "" }, await getCombinedStatement(app, s.partners.pB1!), "전체", today);
    expect(c.footer?.slice(7)).toEqual([25_000_000n, 0n]);
    for (const x of [a, b, c]) for (const r of [...x.rows, x.footer!]) expect(r).toHaveLength(x.columns.length);
  });
});

describe("설정", () => {
  const admin = (n: string) => createUser(owner, { name: n, email: `${n}@example.test`, role: "ADMIN", password: randomUUID(), mustChangePassword: false });
  const upd = (u: { id: string; name: string }, extra: object, by: string) => updateUser(app, { id: u.id, name: u.name, phone: "", role: "ADMIN", isActive: true, ...extra }, { actorId: by });
  it("자사 정보 변경과 감사 로그", async () => {
    await updateCompany(app, { name: "용진솔루션", bizNo: "1234567891", ceo: "대표", vatRounding: "ROUND" }, ctx);
    expect(await owner.auditLog.findFirst()).toMatchObject({ entity: "Company", before: { vatRounding: "FLOOR" }, after: { vatRounding: "ROUND" } });
  });
  it("사용자 추가: 임시 비밀번호는 감사 로그에 없고 첫 로그인 때 변경", async () => {
    const i = await addUser(app, { name: "새 직원", phone: "010-1234-5678", email: "new@example.test", role: "SALES" }, ctx);
    expect(i.password.length).toBeGreaterThanOrEqual(16);
    const u = await owner.user.findUniqueOrThrow({ where: { email: "new@example.test" }, include: { accounts: true } });
    expect(u.mustChangePassword).toBe(true);
    const log = JSON.stringify((await owner.auditLog.findMany()).map((l) => [l.before, l.after]));
    expect(log).not.toContain(i.password);
    expect(log).not.toContain(u.accounts[0]!.password!);
    await expect(addUser(app, { name: "x", phone: "", email: "new@example.test", role: "VIEWER" }, ctx)).rejects.toMatchObject({ code: "DUPLICATE_EMAIL" });
    expect((await listUsers(app)).map((x) => x.email)).toEqual(["new@example.test"]); // 로그인할 수 없는 시드 사용자는 빠진다
  });
  it("자신의 권한 변경·중지·초기화 불가", async () => {
    const a = await admin("a");
    await admin("b");
    await expect(upd(a, { role: "VIEWER" }, a.id)).rejects.toMatchObject({ code: "SELF" });
    await expect(upd(a, { isActive: false }, a.id)).rejects.toMatchObject({ code: "SELF" });
    await expect(resetPassword(app, a.id, { actorId: a.id })).rejects.toMatchObject({ code: "SELF" });
    await upd(a, { name: "이름 변경" }, a.id);
  });
  it("두 관리자가 동시에 서로를 내려도 한 명은 남는다", async () => {
    const [a, b] = [await admin("a"), await admin("b")];
    const r = await Promise.allSettled([upd(b, { isActive: false }, a.id), upd(a, { role: "VIEWER" }, b.id)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("사용 중지·비밀번호 초기화는 로그인을 바로 끊는다", async () => {
    const [a, b] = [await admin("a"), await admin("b")];
    const session = () => owner.session.create({ data: { userId: b.id, token: randomUUID(), expiresAt: new Date(Date.now() + 1e6) } });
    await session();
    const before = await owner.account.findFirstOrThrow({ where: { userId: b.id } });
    await resetPassword(app, b.id, { actorId: a.id });
    expect((await owner.account.findFirstOrThrow({ where: { userId: b.id } })).password).not.toBe(before.password);
    expect(await owner.session.count()).toBe(0);
    await session();
    await upd(b, { isActive: false }, a.id);
    expect(await owner.session.count()).toBe(0);
  });
});
