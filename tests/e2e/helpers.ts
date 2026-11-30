import { expect, type Browser, type Page } from "@playwright/test";

const cache = new Map<string, Awaited<ReturnType<ReturnType<Page["context"]>["storageState"]>>>();

/** 로그인 시도 제한(1분 10회)에 걸리지 않도록 역할별 세션을 다시 쓴다 */
export async function login(browser: Browser, role: string, options = {}) {
  const saved = cache.get(role);
  const page = await (await browser.newContext({ ...options, ...(saved ? { storageState: saved } : {}) })).newPage();
  await page.goto(saved ? "/" : "/login");
  if (!saved) {
    await page.getByLabel("이메일").fill(`${role}@example.test`);
    await page.getByLabel("비밀번호").fill(process.env.E2E_PASSWORD!);
    await page.getByRole("button", { name: "로그인" }).click();
  }
  await expect(page.getByRole("heading", { name: "업무 홈" })).toBeVisible();
  cache.set(role, await page.context().storageState());
  return page;
}
export const panel = (p: Page) => p.getByRole("dialog");
