import { randomBytes } from "node:crypto";
import { afterAll, beforeEach, expect, it } from "vitest";
import { z } from "zod";
import { runAction } from "@/lib/action-core";
import { createUser } from "@/lib/auth/create-user";
import { createCredentialSchema, updateCredentialSchema } from "@/modules/vault/schema";
import { createCredential, deleteCredential, listCredentials, revealCredential, updateCredential } from "@/modules/vault/server/services";
import { app, close, owner, reset } from "./helpers";

const KEY = randomBytes(32).toString("hex");
let actorId: string;
beforeEach(async () => {
  await reset();
  actorId = (await createUser(owner, { name: "경리", email: "acc@example.test", role: "ACCOUNTING", password: "x".repeat(12) })).id;
});
afterAll(close);
const base = { siteName: "홈택스", url: "https://www.hometax.go.kr", username: "yongjin", password: "S3cret!한글", recordDate: "2026-12-03", note1: "세금계산서", note2: "" };

it("평문은 DB와 감사 로그 어디에도 없고, 보기는 감사 로그에 남는다", async () => {
  const row = await createCredential(app, createCredentialSchema.parse(base), { actorId }, KEY);
  const big = (_k: string, v: unknown) => (typeof v === "bigint" ? `${v}` : v);
  const table = JSON.stringify(await owner.$queryRawUnsafe(`SELECT * FROM "SiteCredential"`), big), audit = JSON.stringify(await owner.auditLog.findMany(), big);
  expect(table).not.toContain(base.password);
  expect(audit).not.toContain(base.password);
  expect(audit).not.toContain(row.passwordEnc);
  expect(await revealCredential(app, row.id, { actorId }, KEY)).toBe(base.password);
  expect((await owner.auditLog.findMany({ orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "REVEAL"]);
  expect(await listCredentials(app, "HOMETAX")).toHaveLength(1);
  expect(JSON.stringify(await listCredentials(app, ""))).not.toContain(row.passwordEnc);
});

it("수정: 비밀번호를 비우면 유지, 넣으면 교체. 오래된 화면은 거부. 삭제하면 목록·보기에서 빠진다", async () => {
  const row = await createCredential(app, createCredentialSchema.parse(base), { actorId }, KEY);
  const upd = (extra: object) => updateCredential(app, updateCredentialSchema.parse({ ...base, id: row.id, version: 1, ...extra }), { actorId }, KEY);
  await upd({ password: "", note2: "메모" });
  expect(await revealCredential(app, row.id, { actorId }, KEY)).toBe(base.password);
  await expect(upd({ password: "new" })).rejects.toMatchObject({ code: "CONFLICT" });
  await updateCredential(app, updateCredentialSchema.parse({ ...base, id: row.id, version: 2, password: "new" }), { actorId }, KEY);
  expect(await revealCredential(app, row.id, { actorId }, KEY)).toBe("new");
  expect((await owner.auditLog.findMany({ where: { action: "UPDATE" }, orderBy: { id: "asc" } })).map((l) => (l.after as { passwordChanged?: boolean }).passwordChanged ?? false)).toEqual([false, true]);
  await deleteCredential(app, row.id, { actorId });
  expect(await listCredentials(app, "")).toHaveLength(0);
  await expect(revealCredential(app, row.id, { actorId }, KEY)).rejects.toMatchObject({ code: "NOT_FOUND" });
});

it("키가 없거나 바뀌면 안내 오류, DB는 평문과 잘못된 주소를 거부", async () => {
  await expect(createCredential(app, createCredentialSchema.parse(base), { actorId }, "")).rejects.toMatchObject({ code: "NO_KEY" });
  const row = await createCredential(app, createCredentialSchema.parse(base), { actorId }, KEY);
  await expect(revealCredential(app, row.id, { actorId }, randomBytes(32).toString("hex"))).rejects.toMatchObject({ code: "DECRYPT" });
  const data = { siteName: "x", recordDate: new Date(), createdBy: actorId, updatedBy: actorId };
  await expect(app.siteCredential.create({ data: { ...data, passwordEnc: "plain-password" } })).rejects.toThrow();
  await expect(app.siteCredential.create({ data: { ...data, passwordEnc: row.passwordEnc, url: "javascript:alert(1)" } })).rejects.toThrow();
  expect(createCredentialSchema.safeParse({ ...base, url: "javascript:alert(1)" }).success).toBe(false);
  await expect(app.siteCredential.deleteMany()).rejects.toThrow("42501");
});

it("권한: 영업·조회는 실행되지 않는다", async () => {
  for (const role of ["SALES", "VIEWER"] as const) {
    const r = await runAction(async () => ({ id: actorId, role, mustChangePassword: false, sessionId: "s" }), "vault.manage", z.object({}), async () => "x", {});
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
  }
});
