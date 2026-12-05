import ExcelJS from "exceljs";
import { expect, test, type Page } from "@playwright/test";
import { login, panel } from "./helpers";

const kst = (offset = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(new Date(Date.now() + offset * 864e5));

/** 화면의 '엑셀 양식' 버튼으로 받은 파일 첫 시트의 머리글 아래에 줄을 채운다 */
async function fillTemplate(page: Page, rows: Record<string, string | number>[]) {
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "엑셀 양식" }).click()]);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  expect(book.worksheets.map((s) => s.name)).toHaveLength(3);
  const sheet = book.worksheets[0]!;
  let head = 0;
  const cols = new Map<string, number>();
  sheet.eachRow((row, n) => {
    if (head) return;
    row.eachCell((c, col) => cols.set(String(c.value), col));
    if (cols.has("거래처")) head = n; else cols.clear();
  });
  rows.forEach((r, i) => { for (const [k, v] of Object.entries(r)) sheet.getRow(head + 1 + i).getCell(cols.get(k)!).value = v; });
  return { name: download.suggestedFilename(), mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await book.xlsx.writeBuffer()) };
}

test.describe.configure({ mode: "serial" });

test("엑셀 올리기: 매입 전표 양식 → 오류 미리보기 → 고쳐서 등록 → 지급 엑셀로 결제", async ({ browser }) => {
  const page = await login(browser, "accounting");
  const partner = "코어네트웍스(주)"; // 다른 E2E 와 겹치지 않는 매입처
  await page.goto("/ap");

  const bad = await fillTemplate(page, [
    { 묶음: "1", 전표일: kst(-3), 거래처: partner, 품목명: "엑셀 품목 A", 수량: 2, 단가: 100000 },
    { 묶음: "1", 전표일: kst(-3), 거래처: partner, 품목명: "엑셀 품목 B", 수량: 0, 단가: 50000 },
  ]);
  expect(bad.name).toMatch(/매입등록양식/);
  await page.getByRole("link", { name: "엑셀 올리기" }).click();
  await panel(page).getByLabel("엑셀 파일").setInputFiles(bad);
  await expect(panel(page).getByTestId("import-summary")).toContainText("확인할 줄이 1개");
  await expect(panel(page).getByTestId("import-issues")).toContainText("수량");
  await expect(panel(page).getByRole("button", { name: /건 등록$/ })).toHaveCount(0);

  const good = await fillTemplate(page, [
    { 묶음: "1", 전표일: kst(-3), 거래처: partner, 품목명: "엑셀 품목 A", 수량: 2, 단가: 100000, 승인번호: "20261101-41000000-99990001" },
    { 묶음: "1", 전표일: kst(-3), 거래처: partner, 품목명: "엑셀 품목 B", 수량: 1, 단가: 50000 },
  ]);
  await panel(page).getByLabel("엑셀 파일").setInputFiles(good);
  await expect(panel(page).getByTestId("import-summary")).toContainText("매입 전표 1건을 등록할 수 있습니다");
  await expect(panel(page).getByTestId("import-items")).toContainText("엑셀 품목 A 외 1건");
  await expect(panel(page).getByTestId("import-items")).toContainText("275,000");
  await panel(page).getByRole("button", { name: "1건 등록" }).click();
  await expect(panel(page).getByRole("status")).toContainText("매입 전표 1건을 등록했습니다");
  await panel(page).getByRole("button", { name: "닫고 목록 보기" }).click();
  await expect(panel(page)).toHaveCount(0);
  await page.goto("/ap?q=99990001");
  await expect(page.getByTestId("documents").locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("documents")).toContainText("20261101-41000000-99990001");

  await page.goto("/disbursements");
  const pay = await fillTemplate(page, [{ 지급일: kst(), 거래처: partner, 지급액: 275000, 방법: "현금", 메모: "엑셀 지급" }]);
  await page.getByRole("link", { name: "엑셀 올리기" }).click();
  await panel(page).getByLabel("엑셀 파일").setInputFiles(pay);
  await expect(panel(page).getByTestId("import-summary")).toContainText("지급 1건을 등록할 수 있습니다");
  await panel(page).getByRole("button", { name: "1건 등록" }).click();
  await expect(panel(page).getByRole("status")).toContainText("지급 1건을 등록했습니다");
  await panel(page).getByRole("button", { name: "닫고 목록 보기" }).click();
  await expect(page.getByTestId("recent-payments")).toContainText("엑셀 지급");
});

test("조회 전용 계정에는 엑셀 버튼이 없고 양식도 받을 수 없다", async ({ browser }) => {
  const page = await login(browser, "viewer");
  await page.goto("/ar");
  await expect(page.getByRole("link", { name: "엑셀 올리기" })).toHaveCount(0);
  expect((await page.request.get("/api/template/ar")).status()).toBe(403);
});
