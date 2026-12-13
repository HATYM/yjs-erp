import { readFileSync } from "node:fs";
import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { login, panel, signIn } from "./helpers";

test.describe.configure({ mode: "serial" });

test("8: 거래처 원장 기말 잔액 = 미수채권·미지급금 화면의 거래처별 잔액", async ({ browser }) => {
  const page = await login(browser, "viewer");
  for (const path of ["/ar", "/ap"]) {
    await page.goto(path);
    const rows = await page.getByTestId("summary").locator("tbody tr").evaluateAll((trs) => trs.map((tr) => [tr.querySelector("a")!.textContent!, tr.children[4]!.textContent!]));
    expect(rows).toHaveLength(3);
    for (const [name, balance] of rows as [string, string][]) {
      await page.goto("/partners");
      await page.getByTestId("partners").getByRole("link", { name, exact: true }).click();
      await expect(page.getByRole("heading", { name })).toBeVisible();
      await expect(page.getByTestId("closing")).toHaveText(balance);
      await expect(page.getByTestId("statement").locator("tfoot td").last()).toHaveText(balance);
    }
  }
  await expect(page.getByRole("link", { name: "엑셀 다운로드" })).toHaveCount(0);
});

test("엑셀: 경리는 내려받고 내용이 화면과 같다. 영업·조회·비로그인은 거부", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await page.goto("/ap");
  const total = await page.getByTestId("summary").locator("tfoot td").nth(4).innerText();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 다운로드" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^미지급금_\d{4}-\d{2}-\d{2}\.xlsx$/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.load(new Uint8Array(readFileSync(await file.path())).buffer);
  const sheet = book.worksheets[0]!;
  expect(sheet.lastRow!.getCell(10).value).toBe(Number(total.replaceAll(",", "")));
  await page.goto("/partners");
  await page.getByTestId("partners").getByRole("link", { name: "한빛정보통신(주)", exact: true }).click();
  const closing = await page.getByTestId("closing").innerText();
  const [f2] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 다운로드" }).click()]);
  const b2 = new ExcelJS.Workbook();
  await b2.xlsx.load(new Uint8Array(readFileSync(await f2.path())).buffer);
  expect(b2.worksheets[0]!.lastRow!.getCell(7).value).toBe(Number(closing.replaceAll(",", "")));
  const ledgerUrl = new URL(f2.url()).pathname + new URL(f2.url()).search;
  for (const role of ["sales", "viewer"]) {
    const p = await login(browser, role);
    for (const u of ["/api/export/ar", "/api/export/ap", ledgerUrl]) expect((await p.request.get(u)).status(), `${role} ${u}`).toBe(403);
  }
  expect((await (await browser.newContext()).request.get("/api/export/ar")).status()).toBe(401);
  expect((await page.request.get("/api/export/none")).status()).toBe(404);
});

test("거래처 등록·검증·수정, 조회 계정은 등록 화면을 열 수 없다", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await page.goto("/partners");
  await page.getByRole("link", { name: "+ 거래처 등록" }).click();
  await panel(page).getByLabel("상호").fill("시험테크(주)");
  await panel(page).getByLabel("사업자번호").fill("214-81-00001");
  await expect(panel(page).getByText("국세청 검증번호와 맞지 않습니다")).toBeVisible();
  await panel(page).getByRole("button", { name: "거래처 등록" }).click();
  await expect(panel(page).getByText("매출처와 매입처 중 하나 이상을 선택하세요.")).toBeVisible();
  await panel(page).getByLabel("매출처").check();
  await panel(page).getByLabel("매입처").check();
  await panel(page).getByRole("button", { name: "거래처 등록" }).click();
  await expect(panel(page).getByText('이미 "대한스토리지(주)"에 등록된 사업자번호입니다')).toBeVisible();
  await panel(page).getByLabel("사업자번호").fill("1234567891");
  await panel(page).getByLabel("결제조건 (일)").fill("45");
  await panel(page).getByRole("button", { name: "거래처 등록" }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.getByTestId("partners").getByRole("link", { name: "시험테크(주)", exact: true }).click();
  await page.getByRole("link", { name: "미지급금 원장" }).click();
  await expect(page.getByText("이 기간에 거래 내역이 없습니다.")).toBeVisible();
  // 결제조건 45일이 새 전표의 만기 기본값이 된다
  await page.goto("/ar?form=new");
  await panel(page).getByLabel("매출처").selectOption({ label: "시험테크(주)" });
  await panel(page).getByLabel("전표일").fill("2026-01-01");
  await expect(panel(page).getByLabel("수금 만기")).toHaveValue("2026-02-15");
  await page.goto("/partners");
  await page.getByRole("link", { name: "시험테크(주) 수정" }).click();
  await panel(page).getByLabel("사용 중").uncheck();
  await panel(page).getByRole("button", { name: "거래처 수정 저장" }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(page.getByTestId("partners").getByText("시험테크(주)")).toHaveCount(0);
  const viewer = await login(browser, "viewer");
  await viewer.goto("/partners?form=new");
  await expect(viewer.getByTestId("partners")).toBeVisible();
  await expect(panel(viewer)).toHaveCount(0);
  expect((await viewer.goto("/partners/not-an-id/ledger"))!.status()).toBe(404);
});

test("설정: 관리자만, 사용자 추가 → 임시 비밀번호 → 강제 변경 → 사용 중지", async ({ browser }) => {
  const acc = await login(browser, "accounting");
  for (const p of ["/settings/company", "/settings/users"]) {
    await acc.goto(p);
    await expect(acc.getByRole("heading", { name: "권한이 없습니다" })).toBeVisible();
  }
  const page = await login(browser, "admin");
  await page.goto("/settings/company");
  await page.getByLabel("대표자").fill("시험 대표");
  await page.getByRole("button", { name: "자사 정보 저장" }).click();
  await expect(page.getByText("저장했습니다.")).toBeVisible();
  await page.goto("/settings/users");
  await page.screenshot({ path: "test-results/desktop-users.png" });
  await page.getByLabel("이름", { exact: true }).fill("새 직원");
  await page.getByLabel("이메일", { exact: true }).fill("New@example.test");
  await page.getByLabel("권한", { exact: true }).selectOption("SALES");
  await page.getByRole("button", { name: "사용자 추가" }).click();
  const temp = await page.getByTestId("issued").locator("code").innerText();

  const user = await (await browser.newContext()).newPage();
  await user.goto("/login");
  // 비밀번호 다음에 메일로 받은 인증 코드: 틀리면 원인과 할 일을 보여 준다
  const code = await signIn(user, "new@example.test", temp, { submitCode: false });
  await expect(user.getByRole("status")).toContainText("new@example.test 로 인증 코드를 보냈습니다");
  await user.getByLabel("메일로 받은 인증 코드").fill(code === "000000" ? "111111" : "000000");
  await user.getByRole("button", { name: "확인" }).click();
  await expect(user.getByRole("form", { name: "인증 코드 입력" }).getByRole("alert")).toContainText("인증 코드가 맞지 않습니다");
  await user.screenshot({ path: "test-results/login-code.png" });
  await user.getByLabel("메일로 받은 인증 코드").fill(code);
  await user.getByRole("button", { name: "확인" }).click();
  await expect(user.getByRole("heading", { name: "비밀번호 변경" })).toBeVisible();
  await user.goto("/ar");
  await expect(user.getByRole("heading", { name: "비밀번호 변경" })).toBeVisible();
  expect((await user.request.get("/api/export/ar")).status()).toBe(403);
  const next = `${temp}-new`;
  await user.getByLabel("현재 비밀번호").fill(temp);
  await user.getByLabel("새 비밀번호 (10자 이상)").fill(next);
  await user.getByLabel("새 비밀번호 확인").fill(next);
  await user.getByRole("button", { name: "비밀번호 변경" }).click();
  await expect(user.getByRole("heading", { name: "업무 홈" })).toBeVisible();

  await page.reload();
  const row = page.getByRole("row", { name: /new@example\.test/ });
  await row.getByLabel("사용 중").uncheck();
  await row.getByRole("button", { name: "변경 저장" }).click();
  await expect(row.getByRole("button", { name: "변경 저장" })).toBeDisabled();
  await user.goto("/ar");
  await expect(user.getByRole("button", { name: "로그인" })).toBeVisible();
});

test("화면 캡처와 모바일 넘침 확인", async ({ browser }) => {
  const page = await login(browser, "admin", { viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  await page.goto("/partners");
  await page.screenshot({ path: "test-results/desktop-partners.png" });
  await page.getByTestId("partners").getByRole("link", { name: "대한스토리지(주)", exact: true }).click();
  await expect(page.getByTestId("closing")).toBeVisible();
  await page.screenshot({ path: "test-results/desktop-ledger.png" });
  const ledger = page.url();
  await page.setViewportSize({ width: 400, height: 800 });
  for (const p of ["/partners", ledger, "/settings/company", "/settings/users", "/ar"]) {
    await page.goto(p);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), p).toBeLessThanOrEqual(0);
  }
  await page.screenshot({ path: "test-results/mobile-ar2.png" });
});
