import { expect, it } from "vitest";
import { isConfigured, setupStatus } from "@/lib/config";

it("세 값이 모두 있어야 설정된 것으로 본다", () => {
  const full = { DATABASE_URL: "x", BETTER_AUTH_SECRET: "x", BETTER_AUTH_URL: "x" };
  expect(isConfigured(full)).toBe(true);
  expect(isConfigured({})).toBe(false);
  for (const k of Object.keys(full)) expect(isConfigured({ ...full, [k]: "" })).toBe(false);
});

it("진단에는 빠진 이름만 있고 값은 없다", () => {
  const s = setupStatus({ DATABASE_URL: "postgresql://u:secret@h/d", BETTER_AUTH_SECRET: "topsecret", VERCEL_ENV: "production", VERCEL_GIT_COMMIT_SHA: "abcdef1234567" });
  expect(s).toEqual({ message: expect.any(String), missing: ["BETTER_AUTH_URL"], environment: "production", commit: "abcdef1" });
  expect(JSON.stringify(s)).not.toMatch(/secret/);
});
