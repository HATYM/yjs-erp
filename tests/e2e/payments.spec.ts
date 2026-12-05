import { expect, test, type Page } from "@playwright/test";
import { login, panel } from "./helpers";

const kst = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(Date.now() + offset * 864e5));
async function createDoc(page: Page, kind: "매출" | "매입", partner: string, price: string, docDate: string) {
  await page.goto(kind === "매출" ? "/ar" : "/ap");
  await page.getByRole("link", { name: `+ ${kind} 등록` }).click();
  await panel(page).getByLabel(`${kind}처`).selectOption({ label: partner });
  await panel(page).getByLabel("전표일").fill(docDate);
  await panel(page).getByLabel("품목명").fill("배분 시험");
  await panel(page).getByLabel("단가").fill(price);
  await panel(page).getByRole("button", { name: new RegExp(`^${kind} 등록`) }).click();
  await expect(panel(page).getByTestId("totals")).toBeVisible();
  return /[SP]-\d{4}-\d{3}/.exec(await panel(page).innerText())![0];
}

test.describe.configure({ mode: "serial" });

test("수금 등록: 오래된 전표부터 자동 배분, 직접 수정, 원장·거래처 목록에 날짜 표시", async ({ browser }) => {
  const page = await login(browser, "accounting");
  const partner = "가람대학교 정보전산원";
  const first = await createDoc(page, "매출", partner, "1,000,000", kst(-20));
  const second = await createDoc(page, "매출", partner, "500,000", kst(-5));

  await page.goto("/");
  await page.getByRole("link", { name: "수금 등록", exact: true }).click();
  await expect(page.getByRole("heading", { name: "수금 등록", level: 1 })).toBeVisible();
  await page.getByLabel("매출처").selectOption({ label: `${partner} · 잔액 1,650,000원 (2건)` });
  await page.getByRole("button", { name: "불러오기" }).click();

  const rows = page.getByTestId("allocations");
  await page.getByLabel("수금액 (원)").fill("1,300,000");
  await expect(rows.getByLabel(`${first} 수금액`)).toHaveValue("1,100,000");
  await expect(rows.getByLabel(`${second} 수금액`)).toHaveValue("200,000");
  await expect(page.getByTestId("allocated")).toHaveText("1,300,000");

  await rows.getByLabel(`${second} 수금액`).fill("100,000");
  await expect(page.getByLabel("수금액 (원)")).toHaveValue("1,200,000");
  await page.getByRole("button", { name: "1,200,000원 수금 등록" }).click();
  await expect(page.getByRole("status")).toContainText(`${kst()} ${partner} 수금 1,200,000원을 전표 2건(${first}, ${second})에 등록했습니다.`);
  await expect(rows.getByLabel(`${second} 수금액`)).toHaveValue("");
  await expect(rows).not.toContainText(first);
  await expect(page.getByTestId("recent-payments").getByRole("row").nth(1)).toContainText(`${kst()}${partner}1,200,000계좌이체`);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "test-results/receipts.png", fullPage: true });

  await page.goto("/ar");
  const summary = page.getByTestId("summary").getByRole("row", { name: new RegExp(partner) });
  await expect(summary).toContainText("450,000");
  await expect(summary).toContainText(`${kst(-5)}${kst()}`);
  await page.screenshot({ path: "test-results/ar-dates.png" });
  await page.goto("/partners");
  await expect(page.getByTestId("partners").getByRole("row", { name: new RegExp(partner) })).toContainText(`${kst(-5)}${kst()}`);
});

test("거래처 원장: 공급가·부가세 표시, 미수·미지급 한번에 보기, 상단 고정", async ({ browser }) => {
  const page = await login(browser, "accounting");
  const partner = "가람대학교 정보전산원";
  await page.goto("/ar");
  await expect(page.getByTestId("documents").locator("thead")).toContainText("공급가부가세합계(VAT 포함)");
  await expect(page.getByTestId("documents").getByRole("row", { name: /S-\d{4}-\d{3}.*가람대학교/ }).first()).toContainText("500,00050,000550,000");

  await page.goto("/partners");
  await page.getByTestId("partners").getByRole("link", { name: partner, exact: true }).click();
  await expect(page.getByTestId("statement").locator("thead")).toContainText("공급가부가세매출 합계(VAT 포함)");
  await expect(page.getByTestId("statement").locator("tfoot")).toContainText("1,500,000150,0001,650,0001,200,000450,000");

  await page.screenshot({ path: "test-results/ledger-sales.png" });
  await page.getByRole("link", { name: "미수·미지급 한번에 보기" }).click();
  const combined = page.getByTestId("combined");
  await expect(combined.locator("tbody tr")).toHaveCount(4);
  await expect(combined.locator("tbody tr").first()).toContainText("매출");
  await expect(combined).toContainText("수금");
  await expect(page.getByTestId("ar-closing")).toHaveText("450,000");
  await expect(page.getByTestId("ap-closing")).toHaveText("0");
  await expect(page.getByTestId("net")).toHaveText("450,000");
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 다운로드" }).click()]);
  await page.screenshot({ path: "test-results/ledger-combined.png" });
  expect(file.suggestedFilename()).toMatch(/^거래처원장_가람대학교 정보전산원_\d{4}-\d{2}-\d{2}\.xlsx$/);

  // 상단 고정: 내려도 거래처 이름과 원장 구분 버튼이 보인다
  for (const path of ["", "/ar", "/ap", "/partners"]) {
    if (path) await page.goto(path);
    await page.setViewportSize({ width: 1280, height: 420 });
    await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
    expect(await page.evaluate(() => scrollY)).toBeGreaterThan(0);
    await expect(page.getByRole("heading", { level: 1 })).toBeInViewport();
  }
  await expect(page.getByRole("link", { name: "+ 거래처 등록" })).toBeInViewport();
  await page.setViewportSize({ width: 1280, height: 900 });
});

test("지급 등록: 잔액 합계를 넘으면 막고, 영업·조회는 메뉴와 화면 모두 막힘", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await createDoc(page, "매입", "코어네트웍스(주)", "100,000", kst(-3));
  await page.goto("/disbursements");
  await page.getByLabel("매입처").selectOption({ label: "코어네트웍스(주) · 잔액 110,000원 (1건)" });
  await page.getByRole("button", { name: "불러오기" }).click();
  await page.getByLabel("지급액 (원)").fill("200,000");
  await expect(page.getByRole("form", { name: "지급 등록" }).getByRole("alert")).toHaveText("지급액이 잔액 합계 110,000원보다 큽니다. 잔액 이하로 입력하세요.");
  await expect(page.getByRole("button", { name: /원 지급 등록$/ })).toBeDisabled();
  await page.getByRole("button", { name: "잔액 전액" }).click();
  await page.getByRole("button", { name: "110,000원 지급 등록" }).click();
  await expect(page.getByRole("status")).toContainText("지급 110,000원을 전표 1건");
  await expect(page.getByText("이 매입처는 잔액이 남은 전표가 없습니다")).toBeVisible();

  for (const role of ["sales", "viewer"]) {
    const p = await login(browser, role);
    await expect(p.getByRole("link", { name: "수금 등록", exact: true })).toHaveCount(0);
    for (const path of ["/receipts", "/disbursements"]) {
      await p.goto(path);
      await expect(p.getByRole("heading", { name: "권한이 없습니다" })).toBeVisible();
    }
  }
});
