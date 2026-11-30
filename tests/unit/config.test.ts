import { expect, it } from "vitest";
import { isConfigured } from "@/lib/config";

it("세 값이 모두 있어야 설정된 것으로 본다", () => {
  const full = { DATABASE_URL: "x", BETTER_AUTH_SECRET: "x", BETTER_AUTH_URL: "x" };
  expect(isConfigured(full)).toBe(true);
  expect(isConfigured({})).toBe(false);
  for (const k of Object.keys(full)) expect(isConfigured({ ...full, [k]: "" })).toBe(false);
});
