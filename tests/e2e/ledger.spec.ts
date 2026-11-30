import { expect, test, type Browser, type Page, type Request } from "@playwright/test";

const kst = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(Date.now() + offset * 864e5));
async function login(browser: Browser, role: string, options = {}) {
  const page = await (await browser.newContext(options)).newPage();
  await page.goto("/login");
  await page.getByLabel("이메일").fill(`${role}@example.test`);
  await page.getByLabel("비밀번호").fill(process.env.E2E_PASSWORD!);
  await page.getByRole("button", { name: "로그인" }).click();
  await expect(page.getByRole("heading", { name: "업무 홈" })).toBeVisible();
  return page;
}
const panel = (p: Page) => p.getByRole("dialog");
const totals = (p: Page) => panel(p).getByTestId("totals");
async function create(page: Page, kind: "매출" | "매입", partner: string, price: string, docDate = kst()) {
  await page.goto(kind === "매출" ? "/ar" : "/ap");
  await page.getByRole("link", { name: `+ ${kind} 등록` }).click();
  await panel(page).getByLabel(`${kind}처`).selectOption({ label: partner });
  await panel(page).getByLabel("전표일").fill(docDate);
  await panel(page).getByLabel("품목명").fill("테스트 스토리지");
  await panel(page).getByLabel("단가").fill(price);
}
async function pay(page: Page, label: "수금" | "지급", amount: string) {
  await panel(page).getByLabel(`${label}액 (원)`).fill(amount);
  await panel(page).getByRole("button", { name: `${label} 등록` }).click();
}

test.describe.configure({ mode: "serial" });

test("1~4: 매입 등록, 분할 지급, 초과 지급 거부", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await create(page, "매입", "대한스토리지(주)", "40,000,000");
  await expect(panel(page).getByTestId("calc")).toContainText("44,000,000");
  await panel(page).getByRole("button", { name: "매입 등록 → 미지급금에 반영" }).click();
  await expect(totals(page)).toContainText("미지급금 잔액44,000,000");
  await pay(page, "지급", "20,000,000");
  await expect(totals(page)).toContainText("잔액24,000,000");
  await expect(panel(page).getByText("부분", { exact: true })).toBeVisible();
  await pay(page, "지급", "10000000");
  await expect(totals(page)).toContainText("지급액 (2회)30,000,000");
  await expect(totals(page)).toContainText("잔액14,000,000");
  await pay(page, "지급", "15,000,000");
  await expect(panel(page).getByText("지급액이 잔액 14,000,000원보다 큽니다. 잔액 이하로 입력하세요.")).toBeVisible();
  await expect(panel(page).getByLabel("지급액 (원)")).toHaveValue("15,000,000");
  await panel(page).getByLabel("닫기").click();
  await expect(page.getByTestId("summary").getByRole("row", { name: /대한스토리지/ })).toContainText("14,000,000");
});

test("5~7: 매출, 수금, 만기 경과 연체와 홈 반영, 완료, 취소", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await create(page, "매출", "한빛정보통신(주)", "50000000", kst(-60));
  await panel(page).getByRole("button", { name: "매출 등록 → 미수채권에 반영" }).click();
  await expect(totals(page)).toContainText("미수채권 잔액55,000,000");
  await pay(page, "수금", "30,000,000");
  await expect(totals(page)).toContainText("잔액25,000,000");
  // 만기를 어제로 수정해 만기 경과를 재현
  await panel(page).getByRole("link", { name: "전표 수정" }).click();
  await panel(page).getByLabel("수금 만기").fill(kst(-1));
  await panel(page).getByRole("button", { name: "매출 수정 저장" }).click();
  await expect(panel(page).getByText("연체", { exact: true })).toBeVisible();
  const detail = page.url();
  await page.goto("/");
  await expect(page.getByTestId("kpi-연체 미수")).toContainText("25,000,000");
  await expect(page.getByTestId("kpi-연체 미수")).toContainText("1건");
  await page.goto(detail);
  await panel(page).getByRole("button", { name: "잔액 전액" }).click();
  await panel(page).getByRole("button", { name: "수금 등록" }).click();
  await expect(totals(page)).toContainText("미수채권 잔액0");
  await expect(panel(page).getByText("완료", { exact: true })).toBeVisible();
  await expect(panel(page).getByRole("button", { name: "수금 등록" })).toHaveCount(0);
  // 취소: 사유와 이력이 남고 잔액이 돌아온다
  await panel(page).getByRole("button", { name: "수금 취소" }).last().click();
  await panel(page).getByLabel("취소 사유 (필수)").fill("입금 착오");
  await panel(page).getByRole("button", { name: "수금 취소 확정" }).click();
  await expect(panel(page).getByText("취소 사유: 입금 착오 (ACCOUNTING)")).toBeVisible();
  await expect(totals(page)).toContainText("잔액25,000,000");
});

test("9: VIEWER 는 버튼이 없고, 경리의 요청을 그대로 보내도 거부된다", async ({ browser }) => {
  const acc = await login(browser, "accounting");
  await acc.goto("/ap");
  await acc.getByTestId("documents").getByRole("link", { name: /P-/ }).first().click();
  const captured = acc.waitForRequest((r: Request) => r.method() === "POST" && !!r.headers()["next-action"]);
  await pay(acc, "지급", "1");
  const req = await captured;
  await expect(totals(acc)).toContainText("잔액13,999,999");

  const viewer = await login(browser, "viewer");
  await viewer.goto("/ap?form=new");
  await expect(panel(viewer)).toHaveCount(0);
  await expect(viewer.getByRole("link", { name: "+ 매입 등록" })).toHaveCount(0);
  await viewer.goto(req.url());
  await expect(totals(viewer)).toContainText("13,999,999");
  for (const name of ["지급 등록", "지급 취소", "메모 수정", "전표 삭제"]) await expect(panel(viewer).getByRole("button", { name })).toHaveCount(0);
  await expect(panel(viewer).getByRole("link", { name: "전표 수정" })).toHaveCount(0);
  const res = await viewer.request.post(req.url(), {
    headers: { "next-action": req.headers()["next-action"]!, "content-type": req.headers()["content-type"]!, accept: "text/x-component", origin: "http://localhost:3100" }, data: req.postDataBuffer()!,
  });
  expect(await res.text()).toContain("FORBIDDEN");
  await viewer.reload();
  await expect(totals(viewer)).toContainText("13,999,999");
});

test("SALES 는 매출만 등록하고 결제는 할 수 없다", async ({ browser }) => {
  const page = await login(browser, "sales");
  await page.goto("/ap");
  await expect(page.getByRole("link", { name: "+ 매입 등록" })).toHaveCount(0);
  await create(page, "매출", "미래데이터센터(주)", "1.5");
  await panel(page).getByRole("button", { name: /매출 등록/ }).click();
  await expect(panel(page).getByText("금액은 1원 이상의 정수로 입력하세요.")).toBeVisible();
  await expect(panel(page).getByLabel("품목명")).toHaveValue("테스트 스토리지");
  await panel(page).getByLabel("단가").fill("15");
  await panel(page).getByRole("button", { name: "+ 품목 추가" }).click();
  await panel(page).getByLabel("품목명").nth(1).fill("둘째");
  await panel(page).getByLabel("단가").nth(1).fill("100");
  await expect(panel(page).getByTestId("calc")).toContainText("126"); // 115 + 11(절사)
  await panel(page).getByRole("button", { name: /매출 등록/ }).click();
  await expect(totals(page)).toContainText("잔액126");
  await expect(panel(page).getByRole("button", { name: "수금 등록" })).toHaveCount(0);
});

test("모바일 400px, 다크 모드: 화면이 가로로 넘치지 않는다", async ({ browser }) => {
  const page = await login(browser, "viewer", { viewport: { width: 400, height: 800 }, colorScheme: "dark" });
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  for (const [path, name] of [["/", "home"], ["/ar", "ar"], ["/ap", "ap"], ["/rfq", "rfq"]] as const) {
    await page.goto(path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), path).toBeLessThanOrEqual(0);
    await page.screenshot({ path: `test-results/mobile-${name}.png` });
  }
  await page.goto("/ar");
  await page.getByTestId("documents").getByRole("link", { name: /S-/ }).first().click();
  await expect(totals(page)).toBeVisible();
  await page.screenshot({ path: "test-results/mobile-detail.png" });
  const wide = await login(browser, "accounting", { viewport: { width: 1280, height: 900 }, colorScheme: "light" });
  for (const width of [400, 901, 1024, 1280]) {
    await wide.setViewportSize({ width, height: 900 });
    const over = await wide.locator('[data-testid^="kpi-"]').evaluateAll((els) => els.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.getAttribute("data-testid")));
    expect(over, `${width}px`).toEqual([]);
  }
  await wide.screenshot({ path: "test-results/desktop-home.png" });
  await wide.goto("/ap");
  await wide.screenshot({ path: "test-results/desktop-ap.png" });
  await wide.getByTestId("documents").getByRole("link", { name: /P-/ }).first().click();
  await expect(totals(wide)).toBeVisible();
  await wide.screenshot({ path: "test-results/desktop-detail.png" });
  expect(errors).toEqual([]);
});
