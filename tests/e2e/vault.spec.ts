import { expect, test } from "@playwright/test";
import { login, panel } from "./helpers";

test("사이트 비밀번호: 경리가 등록·보기·수정, 영업·조회는 메뉴와 화면 모두 막힘", async ({ browser }) => {
  const page = await login(browser, "accounting", { permissions: ["clipboard-read", "clipboard-write"] });
  await page.goto("/vault");
  await page.getByRole("link", { name: "+ 사이트 등록" }).click();
  await panel(page).getByLabel("사이트명").fill("홈택스");
  await panel(page).getByLabel("사이트 주소").fill("javascript:alert(1)");
  await panel(page).getByLabel("아이디").fill("yongjin");
  await panel(page).getByLabel("비밀번호", { exact: true }).fill("S3cret!한글");
  await panel(page).getByLabel("비고1").fill("세금계산서");
  await panel(page).getByRole("button", { name: "등록" }).click();
  await expect(panel(page).getByText("주소는 http:// 또는 https:// 로 시작해야 합니다.")).toBeVisible();
  await panel(page).getByLabel("사이트 주소").fill("https://www.hometax.go.kr");
  await panel(page).getByRole("button", { name: "등록" }).click();
  await expect(panel(page)).toHaveCount(0);
  const row = page.getByTestId("vault").getByRole("row", { name: /홈택스/ });
  await expect(row).toContainText("yongjin");
  await expect(row.getByTestId("secret")).toHaveText("••••••••");
  expect(await page.content()).not.toContain("S3cret!한글");
  await row.getByRole("button", { name: "비밀번호 보기" }).click();
  await expect(row.getByTestId("secret")).toHaveText("S3cret!한글");
  await row.getByRole("button", { name: "가리기" }).click();
  await row.getByRole("button", { name: "비밀번호 복사" }).click();
  await expect(row.getByRole("button", { name: "비밀번호 복사" })).toContainText("복사됨");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("S3cret!한글");
  await row.getByRole("link", { name: "홈택스 수정" }).click();
  await panel(page).getByLabel("비고2").fill("대표 인증서 필요");
  await panel(page).getByRole("button", { name: "수정 저장" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(row).toContainText("대표 인증서 필요");
  await row.getByRole("button", { name: "비밀번호 보기" }).click();
  await expect(row.getByTestId("secret")).toHaveText("S3cret!한글");
  await page.setViewportSize({ width: 400, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  // 제목줄 고정: 목록을 끝까지 내려도 제목과 등록 버튼이 위쪽 메뉴에 가리지 않고 보인다
  for (const size of [{ width: 1280, height: 360 }, { width: 400, height: 420 }]) {
    await page.setViewportSize(size);
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    const head = page.getByRole("heading", { name: "사이트 비밀번호", level: 1 });
    const add = page.getByRole("link", { name: "+ 사이트 등록" });
    await expect(head).toBeInViewport();
    await expect(add).toBeInViewport();
    const shell = (await page.locator("aside").boundingBox())!;
    const top = (await head.boundingBox())!.y;
    if (size.width < 900) expect(top).toBeGreaterThanOrEqual(shell.y + shell.height);
    await page.screenshot({ path: `test-results/vault-sticky-${size.width}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 900 });
  // 비밀번호·가리기·복사가 한 줄에 놓인다
  const ys = await Promise.all([row.getByTestId("secret"), row.getByRole("button", { name: "가리기" }), row.getByRole("button", { name: "비밀번호 복사" })]
    .map(async (l) => { const b = (await l.boundingBox())!; return Math.round(b.y + b.height / 2); }));
  expect(Math.max(...ys) - Math.min(...ys)).toBeLessThanOrEqual(2);
  expect(await page.getByTestId("vault").evaluate((t) => t.parentElement!.scrollWidth - t.parentElement!.clientWidth)).toBeLessThanOrEqual(0);
  await page.screenshot({ path: "test-results/desktop-vault.png" });

  const admin = await login(browser, "admin");
  await admin.goto("/settings/audit?entity=SiteCredential");
  await expect(admin.getByTestId("audit")).toContainText("비밀번호 보기");
  expect(await admin.content()).not.toContain("S3cret!한글");

  for (const role of ["sales", "viewer"]) {
    const p = await login(browser, role);
    await expect(p.getByRole("link", { name: "사이트 비밀번호" })).toHaveCount(0);
    await p.goto("/vault");
    await expect(p.getByRole("heading", { name: "권한이 없습니다" })).toBeVisible();
    expect(await p.content()).not.toContain("hometax");
  }
});
