import { randomUUID } from "node:crypto";
import { verifyPassword } from "better-auth/crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { ensureAdmin } from "../../scripts/setup-production";
import { close, owner, reset } from "./helpers";

beforeEach(reset);
afterAll(close);
const admin = { name: "관리자", email: "boss@example.test" };
const works = async (pw: string) => verifyPassword({ hash: (await owner.account.findFirstOrThrow()).password!, password: pw });

it("만들고, 로그인 전이면 다시 발급하고, 이메일이 다르거나 로그인한 뒤에는 건드리지 않는다", async () => {
  const first = await ensureAdmin(owner, admin);
  expect(await works(first!)).toBe(true);
  const second = await ensureAdmin(owner, admin);
  expect(await works(second!)).toBe(true);
  expect(await works(first!)).toBe(false);
  expect(await ensureAdmin(owner, { ...admin, email: "other@example.test" })).toBeNull();
  const u = await owner.user.findFirstOrThrow();
  await owner.session.create({ data: { userId: u.id, token: randomUUID(), expiresAt: new Date(Date.now() + 1e6) } });
  expect(await ensureAdmin(owner, admin)).toBeNull();
  await owner.session.deleteMany();
  await owner.user.update({ where: { id: u.id }, data: { mustChangePassword: false } });
  expect(await ensureAdmin(owner, admin)).toBeNull();
  expect(await works(second!)).toBe(true);
  expect(await owner.user.count()).toBe(1);
});
