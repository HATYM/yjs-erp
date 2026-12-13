import { randomBytes } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { defineConfig } from "@playwright/test";
import { config } from "dotenv";

const env = config({ quiet: true, processEnv: {} }).parsed ?? {};
// E2E 는 전용 DB와 실행할 때마다 만드는 임시 비밀번호만 쓴다. 개발 계정 비밀번호는 읽지 않는다.
process.env.E2E_PASSWORD ??= randomBytes(12).toString("hex");
process.env.E2E_URL = env.E2E_DATABASE_URL ?? "";
// 로그인 메일 인증 코드는 실제로 보내지 않고 이 폴더에 파일로 남긴다(tests/e2e/helpers.ts 가 읽는다)
process.env.E2E_MAIL_OUTBOX ??= join(tmpdir(), `yjs-e2e-mail-${randomBytes(6).toString("hex")}`);
process.env.E2E_OWNER_URL = env.E2E_MIGRATE_DATABASE_URL ?? "";
const baseURL = "http://localhost:3100";

export default defineConfig({
  testDir: "tests/e2e",
  globalSetup: "./tests/e2e/global-setup.ts",
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 10_000 },
  use: { baseURL, channel: "msedge", locale: "ko-KR", timezoneId: "Asia/Seoul" },
  webServer: {
    command: "node node_modules/next/dist/bin/next start -H localhost -p 3100",
    url: `${baseURL}/login`,
    reuseExistingServer: false,
    env: { VAULT_KEY: randomBytes(32).toString("hex"), DATABASE_URL: process.env.E2E_URL, BETTER_AUTH_URL: baseURL, BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), MAIL_OUTBOX_DIR: process.env.E2E_MAIL_OUTBOX },
  },
});
