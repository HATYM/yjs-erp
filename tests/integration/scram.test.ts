import { randomBytes } from "node:crypto";
import pg from "pg";
import { afterAll, expect, it } from "vitest";
import { scramVerifier } from "../../scripts/setup-production";
import { close, owner } from "./helpers";

afterAll(close);
it("SCRAM 검증값으로 정한 비밀번호로 실제 로그인되고, 틀린 비밀번호는 거부된다", async () => {
  // yjs_owner 는 역할을 만들 수 없으므로 자기 비밀번호를 바꿨다가 원래 값으로 되돌린다.
  const url = new URL(process.env.TEST_MIGRATE_DATABASE_URL!);
  const original = decodeURIComponent(url.password), temp = randomBytes(24).toString("hex");
  const login = async (password: string) => {
    const c = new pg.Client({ host: url.hostname, port: Number(url.port), user: url.username, database: url.pathname.slice(1), password });
    await c.connect();
    await c.end();
  };
  try {
    await owner.$executeRawUnsafe(`ALTER ROLE yjs_owner PASSWORD '${scramVerifier(temp)}'`);
    await login(temp);
    await expect(login("wrong")).rejects.toThrow();
  } finally {
    await owner.$executeRawUnsafe(`ALTER ROLE yjs_owner PASSWORD '${scramVerifier(original)}'`);
  }
  await login(original);
});
