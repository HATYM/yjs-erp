import { existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, type Browser, type Page } from "@playwright/test";

const outboxFile = (email: string) => join(process.env.E2E_MAIL_OUTBOX!, `${email.toLowerCase()}.json`);

/** 메일 파일함에 온 최신 인증 코드 */
export async function mailedCode(email: string): Promise<string> {
  await expect.poll(() => existsSync(outboxFile(email)), { message: `${email} 인증 코드 메일` }).toBe(true);
  return /인증 코드: (\d{6})/.exec(JSON.parse(readFileSync(outboxFile(email), "utf8")).text)![1]!;
}

/** 로그인 화면: 이메일·비밀번호 → 메일로 받은 코드 입력 */
export async function signIn(page: Page, email: string, password: string, { submitCode = true } = {}) {
  rmSync(outboxFile(email), { force: true });
  await page.getByLabel("이메일").fill(email);
  await page.getByLabel("비밀번호").fill(password);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("form", { name: "인증 코드 입력" })).toBeVisible();
  // 코드 칸은 비어 있어야 한다(비밀번호가 남아 보이면 안 됨)
  await expect(page.getByLabel("메일로 받은 인증 코드")).toHaveValue("");
  const code = await mailedCode(email);
  if (!submitCode) return code;
  await page.getByLabel("메일로 받은 인증 코드").fill(code);
  await page.getByRole("button", { name: "확인" }).click();
  return code;
}

const cache = new Map<string, Awaited<ReturnType<ReturnType<Page["context"]>["storageState"]>>>();

/** 로그인 시도 제한(1분 10회)에 걸리지 않도록 역할별 세션을 다시 쓴다 */
export async function login(browser: Browser, role: string, options = {}) {
  const saved = cache.get(role);
  const page = await (await browser.newContext({ ...options, ...(saved ? { storageState: saved } : {}) })).newPage();
  await page.goto(saved ? "/" : "/login");
  if (!saved) await signIn(page, `${role}@example.test`, process.env.E2E_PASSWORD!);
  await expect(page.getByRole("heading", { name: "업무 홈" })).toBeVisible();
  cache.set(role, await page.context().storageState());
  return page;
}
export const panel = (p: Page) => p.getByRole("dialog");
