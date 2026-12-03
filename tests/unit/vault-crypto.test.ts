import { randomBytes } from "node:crypto";
import { expect, it } from "vitest";
import { decryptSecret, encryptSecret, parseKey } from "@/modules/vault/lib/crypto";

const key = randomBytes(32);
it("암호화·복호화, 같은 값도 매번 다른 암호문", () => {
  for (const plain of ["", "p@ss word!", "한글비밀번호", "x".repeat(500)]) {
    const a = encryptSecret(key, plain, "id-1"), b = encryptSecret(key, plain, "id-1");
    expect(a).not.toBe(b);
    expect(a).not.toContain(plain || "\u0000");
    expect(a).toMatch(/^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*$/);
    expect(decryptSecret(key, a, "id-1")).toBe(plain);
  }
});
it("다른 키, 다른 레코드, 변조된 암호문은 복호화 실패", () => {
  const c = encryptSecret(key, "secret", "id-1");
  expect(() => decryptSecret(randomBytes(32), c, "id-1")).toThrow();
  expect(() => decryptSecret(key, c, "id-2")).toThrow();
  const parts = c.split(".");
  parts[3] = Buffer.from("tampered!").toString("base64url");
  expect(() => decryptSecret(key, parts.join("."), "id-1")).toThrow();
});
it("키 형식: 64자리 hex 또는 32바이트 base64 만", () => {
  expect(parseKey(randomBytes(32).toString("hex"))?.length).toBe(32);
  expect(parseKey(randomBytes(32).toString("base64"))?.length).toBe(32);
  for (const k of [undefined, "", "short", randomBytes(16).toString("hex")]) expect(parseKey(k)).toBeNull();
});
