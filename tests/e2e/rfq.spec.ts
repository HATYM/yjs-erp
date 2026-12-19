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

test("견적 업체 목록: 엑셀 표를 붙여 넣어 한 번에 등록하고 고친다", async ({ browser }) => {
  const page = await login(browser, "sales");
  await page.goto("/rfq");
  await page.getByRole("link", { name: "업체 목록 관리" }).click();
  await expect(page.getByRole("heading", { name: "견적 업체 목록", level: 1 })).toBeVisible();
  await page.getByLabel("업체 표 붙여넣기").fill([
    "구분\t업체\t담당자\t직함\t이메일",
    "국내\t가나업체\t홍길동\t팀장\tdomestic-vendor@example.test",
    "국내\t다라업체\t\t\tdomestic2@example.test",
    "해외\t마바업체\t김철수\t님\toverseas-vendor@example.test",
    "기타\t잘못된업체\t\t\tx@example.test",
  ].join("\n"));
  await expect(page.getByRole("status")).toContainText("읽은 업체 3곳, 확인할 줄 1개");
  await page.getByRole("button", { name: "3곳 넣기" }).click();
  await expect(page.getByText("3곳을 추가했습니다.")).toBeVisible();
  await expect(page.getByTestId("vendor-list-국내").locator("tbody tr")).toHaveCount(2);
  await expect(page.getByTestId("vendor-list-해외").locator("tbody tr")).toHaveCount(1);
  // 같은 이메일은 건너뛴다
  await page.getByLabel("업체 표 붙여넣기").fill("국내\t가나업체2\t\t\tDOMESTIC-vendor@example.test");
  await page.getByRole("button", { name: "1곳 넣기" }).click();
  await expect(page.getByText("0곳을 추가했습니다. 같은 이메일이 있어 내용을 고친 곳: 가나업체2.")).toBeVisible();
  // 이름을 되돌린다: 국내·해외 제목 줄 아래 '선택' 열이 있는 표
  await page.getByLabel("업체 표 붙여넣기").fill("국내\n선택\t업체\t담당자\t직함\t이메일\n체크박스\t가나업체\t홍길동\t팀장\tdomestic-vendor@example.test");
  await page.getByRole("button", { name: "1곳 넣기" }).click();
  await expect(page.getByText("같은 이메일이 있어 내용을 고친 곳: 가나업체.")).toBeVisible();
  // 수정: 다라업체는 사용 안 함
  await page.getByRole("checkbox", { name: "다라업체 사용" }).uncheck();
  await page.getByTestId("vendor-list-국내").getByRole("row", { name: /다라업체/ }).getByRole("button", { name: "저장" }).click();
  await expect(page.getByTestId("vendor-list-국내").getByRole("row", { name: /다라업체/ }).getByRole("button", { name: "저장" })).toBeDisabled();
  // '+ 업체 추가' 버튼으로 한 곳 직접 추가 → 삭제
  const overseas = page.getByTestId("vendor-list-해외");
  await page.locator("section", { has: overseas }).getByRole("button", { name: "+ 업체 추가" }).click();
  await expect(page.getByLabel("새 업체 구분")).toHaveValue("해외");
  await page.getByLabel("새 업체 업체").fill("사아업체");
  await page.getByLabel("새 업체 담당자").fill("박민수");
  await page.getByLabel("새 업체 이메일").fill("Single-Add@example.test");
  await page.getByRole("button", { name: "추가", exact: true }).click();
  await expect(page.getByText("사아업체을(를) 추가했습니다.")).toBeVisible();
  await expect(overseas.locator("tbody tr")).toHaveCount(2);
  await expect(page.getByRole("textbox", { name: "사아업체 이메일" })).toHaveValue("single-add@example.test");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "사아업체 삭제" }).click();
  await expect(overseas.locator("tbody tr")).toHaveCount(1);
});

test("견적요청: 엑셀 붙여넣기 → 저장 → 국내·해외 업체 여러 곳 선택 → 메일 일괄 발송", async ({ browser }) => {
  const page = await login(browser, "sales");
  await page.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "견적요청" }).click();
  await expect(page.getByRole("heading", { name: "견적요청", level: 1 })).toBeVisible();
  await page.getByRole("link", { name: "+ 견적요청 작성" }).click();

  // 저장 전 검사: 제목·품목 없음
  await expect(page.getByLabel(/^요청 제목/)).toHaveValue("[견적요청_용진솔루션] 제조사_OOO");
  await page.getByRole("button", { name: "저장만" }).click();
  await expect(page.getByText("제목의 OOO 를 제조사·대표 항목으로 바꾸세요.")).toBeVisible();

  await page.getByLabel(/^요청 제목/).fill("[견적요청_용진솔루션] HPE 디스크 증설");
  await expect(page.getByLabel("고객 (선택)")).toHaveCount(0);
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
  // Condition 은 콤보박스(New·Bulk·Refur·Renew)
  await expect(page.getByLabel("2번 Condition")).toHaveText(/Refur/);
  // Condition: 누르면 New·Bulk·Refur·Renew 체크박스 목록, 여러 개 고를 수 있다
  await page.getByLabel("1번 Condition").click();
  const list = page.getByRole("group", { name: "1번 Condition 목록" });
  await expect(list.getByRole("checkbox")).toHaveCount(4);
  await expect(list.getByRole("checkbox", { name: "New", exact: true })).toBeChecked();
  await list.getByRole("checkbox", { name: "New", exact: true }).uncheck();
  await list.getByRole("checkbox", { name: "Bulk" }).check();
  await list.getByRole("checkbox", { name: "Refur" }).check();
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(page.getByLabel("1번 Condition")).toHaveText(/Bulk, Refur/);
  // 줄 체크박스로 선택삭제: 빈 줄 하나 추가 후 지운다
  await page.getByRole("button", { name: "항목 추가" }).click();
  const before = await page.getByTestId("rfq-lines").locator("tbody tr").count();
  await page.getByRole("checkbox", { name: `${before}번 줄 선택` }).check();
  await page.getByRole("button", { name: "선택삭제 (1)" }).click();
  await expect(page.getByTestId("rfq-lines").locator("tbody tr")).toHaveCount(before - 1);
  await expect(page.getByRole("button", { name: "+10줄" })).toBeVisible();
  await expect(page.getByRole("button", { name: "모두지우기" })).toBeVisible();
  // 표의 칸에 바로 붙여넣기: 제품명 칸부터 제품명·수량 두 열만 복사한 경우
  await paste(page, page.getByLabel("3번 제품명"), "HPE 1.92TB NVMe SSD\t4\nHPE 전원 공급 장치\tx");
  await expect(page.getByLabel("3번 제품명")).toHaveValue("HPE 1.92TB NVMe SSD");
  await expect(page.getByLabel("3번 수량")).toHaveValue("4");
  await page.getByRole("button", { name: "저장만" }).click();
  await expect(page.getByLabel("4번 수량")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("4번 수량").fill("2");

  // 작성 화면에서 바로 업체 선택: 국내·해외 표(선택·업체·담당자·직함·이메일), 사용 안 하는 업체는 나오지 않는다
  await expect(page.getByTestId("vendors-국내")).toContainText("가나업체");
  await expect(page.getByTestId("vendors-국내")).toContainText("팀장");
  await expect(page.getByTestId("vendors-국내")).not.toContainText("다라업체");
  await expect(page.getByTestId("vendors-해외")).toContainText("해외 소싱");
  await page.getByRole("checkbox", { name: "국내 업체 전체 선택" }).check();
  await page.getByRole("checkbox", { name: /^마바업체 / }).check();
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "test-results/desktop-rfq-new.png", fullPage: true });
  await page.getByLabel("2번 Condition").scrollIntoViewIfNeeded();
  await page.getByLabel("2번 Condition").click();
  await page.screenshot({ path: "test-results/desktop-rfq-condition.png" });
  await page.keyboard.press("Escape");
  page.once("dialog", (d) => { expect(d.message()).toContain("2곳에 견적요청 메일을 보냅니다."); void d.accept(); });
  await page.getByRole("button", { name: "저장하고 메일 발송 (2곳)" }).click();

  await expect(page.getByTestId("send-result")).toContainText("저장하고 2곳에 견적요청 메일을 보냈습니다.");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("[견적요청_용진솔루션] HPE 디스크 증설");
  await expect(page.getByTestId("rfq-items").locator("tbody tr")).toHaveCount(4);
  await expect(page.getByTestId("rfq-items")).toContainText("Bulk, Refur");
  await expect(page.getByTestId("rfq-sends").locator("tbody tr")).toHaveCount(2);

  // 업체마다 따로 보냈고, 답장은 보낸 직원에게, 엑셀 첨부
  const ko = JSON.parse(readFileSync(outbox("domestic-vendor@example.test"), "utf8"));
  const en = JSON.parse(readFileSync(outbox("overseas-vendor@example.test"), "utf8"));
  expect(ko).toMatchObject({ to: "domestic-vendor@example.test", replyTo: "sales@example.test", fromName: expect.stringMatching(/\S/), subject: expect.stringMatching(/^\[견적요청_용진솔루션\] HPE 디스크 증설 \(\d{6}#01\)$/) });
  expect(ko.text.split("\n")[0]).toBe("가나업체 홍길동 팀장님, 안녕하세요.");
  expect(en.text.split("\n")[0]).toBe("마바업체 김철수 님, 안녕하세요.");
  expect(ko.text).toContain("\nBulk\t870759-B21");
  expect(ko.text).toContain("\nRefur\t870759-B21");
  expect(ko.text).not.toContain("Bulk, Refur");
  expect(ko.text).toContain("870759-B21\t870795-001\tHPE 900GB SAS 12G HDD\t24");
  expect(existsSync(outbox("domestic2@example.test"))).toBe(false);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(new Uint8Array(Buffer.from(ko.attachments[0].base64, "base64")).buffer);
  expect(wb.worksheets[0]!.getCell("A3").value).toBe("To: 가나업체");
  // 1번 품목(Bulk, Refur)이 두 줄로 펼쳐져 4번 품목은 13행
  expect(wb.worksheets[0]!.getRow(13).getCell(4).value).toBe("HPE 전원 공급 장치");
  expect(existsSync(outbox("a@example.test"))).toBe(false);

  // 엑셀 미리 내려받기
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 내려받기" }).click()]);
  expect(file.suggestedFilename()).toMatch(/^\[견적요청_용진솔루션\] HPE 디스크 증설 \d{6}#01\.xlsx$/);
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.screenshot({ path: "test-results/desktop-rfq.png", fullPage: true });

  // 목록과 복사
  await page.goto("/rfq");
  await expect(page.getByTestId("rfqs")).toContainText("2곳");
  await page.getByRole("link", { name: /#01 복사/ }).click();
  await expect(page.getByLabel(/^요청 제목/)).toHaveValue("[견적요청_용진솔루션] HPE 디스크 증설");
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
