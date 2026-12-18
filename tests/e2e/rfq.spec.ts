import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { login } from "./helpers";

test.describe.configure({ mode: "serial" });

const outbox = (email: string) => join(process.env.E2E_MAIL_OUTBOX!, `${email}.json`);
/** 클립보드를 거치지 않고 붙여넣기 이벤트를 보낸다(엑셀에서 Ctrl+V 한 것과 같음) */
async function paste(page: Page, selector: ReturnType<Page["getByLabel"]>, text: string) {
  await selector.evaluate((el, t) => {
    const dt = new DataTransfer();
    dt.setData("text/plain", t);
    el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true }));
  }, text);
}
const panel = (page: Page) => page.getByRole("dialog");

test("거래처 관리: 매입처에 국내 업체·해외 업체 구분과 이메일", async ({ browser }) => {
  const page = await login(browser, "accounting");
  for (const [name, email, kind] of [["대한스토리지(주)", "domestic-vendor@example.test", "국내 업체"], ["넥스트서버(주)", "overseas-vendor@example.test", "해외 업체"]] as const) {
    await page.goto("/partners");
    await page.getByRole("link", { name: `${name} 수정` }).click();
    await panel(page).getByLabel("이메일").fill(email);
    await panel(page).getByRole("radio", { name: new RegExp(`^${kind}`) }).check();
    await panel(page).getByRole("button", { name: "거래처 수정 저장" }).click();
    await expect(panel(page)).toHaveCount(0);
  }
  await expect(page.getByTestId("partners").getByRole("row", { name: /넥스트서버/ })).toContainText("매입처 · 해외");
});

test("견적요청: 엑셀 붙여넣기 → 저장 → 국내·해외 업체 여러 곳 선택 → 메일 일괄 발송", async ({ browser }) => {
  const page = await login(browser, "sales");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "견적요청" }).click();
  await expect(page.getByRole("heading", { name: "견적요청", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "+ 견적요청 작성" }).click();

  // 저장 전 검사: 제목·품목 없음
  await page.getByRole("button", { name: "견적요청 저장" }).click();
  await expect(page.getByText("요청 제목을 입력하세요.")).toBeVisible();

  await page.getByLabel("요청 제목").fill("HPE 디스크 증설");
  // 견적요청서 양식을 머리글째 복사해 붙여넣기 상자에
  await paste(page, page.getByLabel("엑셀 붙여넣기"), [
    "Condition\tP/N\tP/N#2\t제품명\t수량\t단가\t공급가\t비고",
    "New\t870759-B21\t870795-001\tHPE 900GB SAS 12G HDD\t24\t\t\t",
    "Refur\tP04474-B21\t\tHPE 480GB SATA SSD\t10 EA\t\t\t재고 확인",
  ].join("\r\n"));
  await expect(page.getByRole("status")).toContainText("2줄을 추가했습니다. 첫 줄 머리글로 열을 맞췄습니다.");
  await expect(page.getByLabel("1번 P/N", { exact: true })).toHaveValue("870759-B21");
  await expect(page.getByLabel("2번 수량")).toHaveValue("10");
  await expect(page.getByLabel("2번 비고")).toHaveValue("재고 확인");
  // 표의 칸에 바로 붙여넣기: 제품명 칸부터 제품명·수량 두 열만 복사한 경우
  await paste(page, page.getByLabel("3번 제품명"), "HPE 1.92TB NVMe SSD\t4\nHPE 전원 공급 장치\tx");
  await expect(page.getByLabel("3번 제품명")).toHaveValue("HPE 1.92TB NVMe SSD");
  await expect(page.getByLabel("3번 수량")).toHaveValue("4");
  await page.getByRole("button", { name: "견적요청 저장" }).click();
  await expect(page.getByLabel("4번 수량")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("4번 수량").fill("2");
  await page.getByRole("button", { name: "견적요청 저장" }).click();

  await expect(page.getByText("저장했습니다. 아래에서 업체를 골라 견적요청 메일을 보내세요.")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^\d{6}#01 HPE 디스크 증설$/);
  await expect(page.getByTestId("rfq-items").locator("tbody tr")).toHaveCount(4);

  // 업체 선택: 국내·해외 묶음, 이메일 없는 업체는 고를 수 없다
  await expect(page.getByTestId("vendors-국내")).toContainText("대한스토리지(주)");
  await expect(page.getByTestId("vendors-국내")).toContainText("국내 재고 운영");
  await expect(page.getByTestId("vendors-해외")).toContainText("해외 소싱");
  await expect(page.getByRole("checkbox", { name: "코어네트웍스(주)" })).toBeDisabled();
  await page.getByRole("checkbox", { name: "국내 업체 전체 선택" }).check();
  await page.getByRole("checkbox", { name: "넥스트서버(주)" }).check();
  page.once("dialog", (d) => { expect(d.message()).toContain("2곳에 견적요청 메일을 보냅니다."); expect(d.message()).not.toContain("영어"); void d.accept(); });
  await page.getByRole("button", { name: "견적요청 메일 발송 (2곳)" }).click();
  await expect(page.getByTestId("send-result")).toContainText("2곳 발송 완료");
  await expect(page.getByTestId("rfq-sends").locator("tbody tr")).toHaveCount(2);

  // 업체마다 따로 보냈고, 답장은 보낸 직원에게, 엑셀 첨부
  const ko = JSON.parse(readFileSync(outbox("domestic-vendor@example.test"), "utf8"));
  const en = JSON.parse(readFileSync(outbox("overseas-vendor@example.test"), "utf8"));
  expect(ko).toMatchObject({ to: "domestic-vendor@example.test", replyTo: "sales@example.test", subject: expect.stringMatching(/^\[견적요청\] \d{6}#01 HPE 디스크 증설/) });
  expect(en.subject).toMatch(/^\[견적요청\] /);
  expect(en.text).toContain("넥스트서버(주) 담당자님");
  expect(ko.text).toContain("870759-B21\t870795-001\tHPE 900GB SAS 12G HDD\t24");
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(Buffer.from(ko.attachments[0].base64, "base64")).buffer);
  expect(wb.worksheets[0]!.getCell("A4").value).toBe("To: 대한스토리지(주)");
  expect(wb.worksheets[0]!.getRow(12).getCell(4).value).toBe("HPE 전원 공급 장치");
  expect(existsSync(outbox("a@example.test"))).toBe(false);

  // 엑셀 미리 내려받기
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 내려받기" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^\(견적요청\) \d{6}#01 HPE 디스크 증설\.xlsx$/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "test-results/desktop-rfq.png", fullPage: true });

  // 목록과 복사
  await page.goto("/rfq");
  await expect(page.getByTestId("rfqs")).toContainText("2곳");
  await page.getByRole("link", { name: /#01 복사/ }).click();
  await expect(page.getByLabel("요청 제목")).toHaveValue("HPE 디스크 증설");
  await expect(page.getByLabel("4번 제품명")).toHaveValue("HPE 전원 공급 장치");
  await page.setViewportSize({ width: 400, height: 800 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

test("조회 직원은 목록·내용만 보고 발송할 수 없다", async ({ browser }) => {
  const page = await login(browser, "viewer");
  await page.goto("/rfq");
  await expect(page.getByRole("link", { name: "+ 견적요청 작성" })).toHaveCount(0);
  await page.getByTestId("rfqs").getByRole("link", { name: "HPE 디스크 증설" }).click();
  await expect(page.getByTestId("rfq-items")).toBeVisible();
  await expect(page.getByRole("button", { name: /견적요청 메일 발송/ })).toHaveCount(0);
  await page.goto("/rfq/new");
  await expect(page.getByRole("heading", { name: "권한이 없습니다" })).toBeVisible();
});
