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

test("세금계산서 승인번호 입력·검색, 목록에서 바로 수정, 수금 수정", async ({ browser }) => {
  const page = await login(browser, "accounting");
  await page.goto("/ar");
  await page.getByRole("link", { name: "+ 매출 등록" }).click();
  await panel(page).getByLabel("매출처").selectOption({ label: "미래데이터센터(주)" });
  await panel(page).getByLabel("품목명").fill("승인번호 시험");
  await panel(page).getByLabel("단가").fill("200,000");
  await panel(page).getByLabel("전자세금계산서 승인번호 (선택)").fill("1234");
  await panel(page).getByRole("button", { name: /^매출 등록/ }).click();
  await expect(panel(page).getByText("승인번호는 숫자 24자리입니다")).toBeVisible();
  await panel(page).getByLabel("전자세금계산서 승인번호 (선택)").fill("202612054100000099990001");
  await panel(page).getByLabel("전자세금계산서 승인번호 (선택)").blur();
  await expect(panel(page).getByLabel("전자세금계산서 승인번호 (선택)")).toHaveValue("20261205-41000000-99990001");
  await panel(page).getByRole("button", { name: /^매출 등록/ }).click();
  await expect(panel(page).getByTestId("tax-invoice-no")).toHaveText("20261205-41000000-99990001");
  const docNo = /S-\d{4}-\d{3}/.exec(await panel(page).innerText())![0];
  await panel(page).getByLabel("닫기").click();
  await expect(panel(page)).toHaveCount(0);

  // 같은 번호는 다른 매출 전표에 쓸 수 없다
  await page.getByRole("link", { name: "+ 매출 등록" }).click();
  await panel(page).getByLabel("매출처").selectOption({ label: "미래데이터센터(주)" });
  await panel(page).getByLabel("품목명").fill("중복 시험");
  await panel(page).getByLabel("단가").fill("1,000");
  await panel(page).getByLabel("전자세금계산서 승인번호 (선택)").fill("20261205-41000000-99990001");
  await panel(page).getByRole("button", { name: /^매출 등록/ }).click();
  await expect(panel(page).getByText(`이 승인번호는 이미 ${docNo} 전표에 등록되어 있습니다`)).toBeVisible();
  await panel(page).getByLabel("닫기").click();
  await expect(panel(page)).toHaveCount(0);

  // 승인번호로 검색하고, 목록의 수정 버튼으로 바로 수정 화면을 연다
  await page.getByLabel("검색").fill("99990001");
  await page.getByRole("button", { name: "조회" }).click();
  await expect(page).toHaveURL(/q=99990001/);
  const docs = page.getByTestId("documents");
  await expect(docs.locator("tbody tr")).toHaveCount(1);
  await expect(docs).toContainText("20261205-41000000-99990001");
  await docs.getByRole("link", { name: `${docNo} 수정` }).click();
  await expect(panel(page).getByRole("button", { name: "매출 수정 저장" })).toBeVisible();
  await panel(page).getByLabel("메모").fill("목록에서 수정");
  await panel(page).getByRole("button", { name: "매출 수정 저장" }).click();
  await expect(panel(page).getByText("목록에서 수정")).toBeVisible();

  // 수금 등록 후 수정: 금액을 바꾸면 기존 건은 취소로 남고 새 건이 생긴다
  await panel(page).getByLabel("수금액 (원)").fill("100,000");
  await panel(page).getByRole("button", { name: "수금 등록" }).click();
  await expect(panel(page).getByTestId("totals")).toContainText("120,000");
  await panel(page).getByRole("button", { name: "수금 수정" }).click();
  const form = panel(page).getByRole("form", { name: "수금 수정" });
  await form.getByLabel("수금액 (원)").fill("150,000");
  await form.getByRole("button", { name: "수정 저장" }).click();
  await expect(form.getByText("수정 사유를 입력하세요.")).toBeVisible();
  await form.getByLabel(/수정 사유/).fill("입금액 오기");
  await form.getByRole("button", { name: "수정 저장" }).click();
  await expect(panel(page).getByTestId("totals")).toContainText("수금액 (1회)150,000");
  await expect(panel(page).getByTestId("totals")).toContainText("70,000");
  await expect(panel(page).getByTestId("payments")).toContainText("취소 사유: 수정: 입금액 오기");
  await page.screenshot({ path: "test-results/payment-edit.png" });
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
