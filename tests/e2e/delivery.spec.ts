import ExcelJS from "exceljs";
import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe.configure({ mode: "serial" });

test("납품확인서: 영업 메뉴에서 열기, 품목 자동완성, 등록 → 이력 → 엑셀 → 수정 → 수신처 불러오기", async ({ browser }) => {
  const admin = await login(browser, "admin");
  await admin.goto("/delivery/products");
  await admin.getByLabel("P/N").fill("E2E-PN-001");
  await admin.getByLabel("Description").fill("E2E 테스트 스토리지 2TB");
  await admin.getByRole("button", { name: "저장" }).click();
  await expect(admin.getByTestId("products")).toContainText("E2E-PN-001");
  await expect(admin.getByTestId("products")).toContainText("직접 등록");

  const page = await login(browser, "accounting");
  // 왼쪽 메뉴: 영업 › 견적요청 · 견적서 아래 납품확인서
  const nav = page.getByRole("navigation").first();
  const links = await nav.getByRole("link").allInnerTexts();
  const i = links.findIndex((t) => t.includes("견적서"));
  expect(links[i + 1]).toContain("납품확인서");
  await nav.getByRole("link", { name: "납품확인서" }).click();
  await expect(page.getByRole("heading", { name: "납품확인서 제작", level: 1 })).toBeVisible();
  await expect(page.getByLabel("담당자", { exact: true }).first()).toHaveValue("ACCOUNTING");

  await page.getByLabel("1행 SKU").fill("e2e-pn");
  await page.getByRole("option", { name: /E2E-PN-001/ }).click();
  await expect(page.getByLabel("1행 Description")).toHaveValue("E2E 테스트 스토리지 2TB");
  await page.getByRole("button", { name: "+ 제품 추가" }).click();
  await page.getByLabel("2행 SKU").fill("NEW-PN-002");
  await page.getByLabel("2행 Description").fill("새 품목 설치비");
  await page.getByLabel("2행 수량").fill("2");
  await page.getByLabel("배송 방법").selectOption("택배");
  await page.getByLabel("주소", { exact: true }).fill("서울시 강남구 테헤란로 1");
  await page.getByLabel("회사명", { exact: true }).last().fill("가람대학교 정보전산원");
  await page.getByLabel("담당자", { exact: true }).last().fill("홍길동");
  await page.getByLabel("직함").fill("주임");
  await expect(page.getByTestId("paper-lines")).toContainText("NEW-PN-002");
  await expect(page.getByTestId("cut-line")).toBeVisible();
  await page.screenshot({ path: "test-results/delivery-editor.png", fullPage: true });

  await page.getByRole("button", { name: "납품확인서 등록" }).click();
  await expect(page).toHaveURL(/\/delivery\/history\?recent=/);
  await expect(page.getByRole("status").first()).toContainText("저장했습니다");
  const row = page.getByTestId("history").getByRole("row", { name: /가람대학교/ }).first();
  await expect(row).toContainText("E2E-PN-001");
  await expect(row).toContainText("홍길동 주임");
  await expect(page.getByTestId("total")).toContainText("제품 수량 3개");
  await page.screenshot({ path: "test-results/delivery-history.png", fullPage: true });

  // 원본 양식 엑셀
  const [download] = await Promise.all([page.waitForEvent("download"), row.getByRole("link", { name: "Excel" }).click()]);
  expect(download.suggestedFilename()).toMatch(/납품확인서 가람대학교 정보전산원\.xlsx$/);
  const book = new ExcelJS.Workbook();
  await book.xlsx.readFile(await download.path());
  const ws = book.worksheets[0]!;
  expect([ws.getCell("C15").value, ws.getCell("C16").value, ws.getCell("E8").value, ws.getCell("F9").value, ws.getCell("G9").value, ws.getCell("C12").value])
    .toEqual(["가람대학교 정보전산원", "홍길동 주임", "E2E-PN-001", "새 품목 설치비", 2, "택배"]);
  expect(ws.getImages()).toHaveLength(1);

  // 수정
  await row.getByRole("link", { name: /수정$/ }).click();
  await expect(page.getByText("기존 이력 수정 중")).toBeVisible();
  await page.getByLabel("BOX 수량").fill("3");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "수정 완료" }).click();
  await expect(page).toHaveURL(/\/delivery\/history\?recent=/);
  await expect(page.getByTestId("total")).toContainText("BOX 3개");

  // 새로 쓸 때 기존 수신처 불러오기
  await page.goto("/delivery");
  await page.getByLabel("기존 수신처 검색").fill("가람");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByTestId("recipients").getByRole("button", { name: /가람대학교/ }).click();
  await expect(page.getByLabel("직함")).toHaveValue("주임");

  // 입력해서 불러오기: 받는 곳 담당자 이름 → 수신처 전체, 보내는 담당자 → 연락처, Description → P/N
  await page.goto("/delivery");
  await page.getByLabel("담당자", { exact: true }).last().fill("홍길");
  await page.getByRole("listbox", { name: "기존 수신처" }).getByRole("option", { name: /가람대학교/ }).click();
  await expect(page.getByLabel("직함")).toHaveValue("주임");
  await expect(page.getByLabel("주소", { exact: true })).toHaveValue("서울시 강남구 테헤란로 1");
  const sender = page.getByLabel("담당자", { exact: true }).first();
  await sender.fill("ADM");
  await expect(page.getByRole("listbox", { name: "담당자 목록" }).getByRole("option")).toHaveText(["ADMIN"]);
  await sender.press("ArrowDown");
  await sender.press("Enter");
  await expect(sender).toHaveValue("ADMIN");
  await page.getByLabel("1행 Description").fill("스토리지 2TB");
  await page.getByRole("option", { name: /E2E-PN-001/ }).click();
  await expect(page.getByLabel("1행 SKU")).toHaveValue("E2E-PN-001");

  // 너무 많은 줄은 위쪽 절반을 넘는다고 막는다
  for (let n = 0; n < 9; n++) await page.getByRole("button", { name: "+ 제품 추가" }).click();
  for (let n = 1; n <= 10; n++) await page.getByLabel(`${n}행 Description`).fill(`긴 품목 설명 ${n} `.repeat(4));
  await expect(page.getByRole("alert").filter({ hasText: "상단 절반을 초과" })).toBeVisible();

  // 처음 본 P/N 은 품목에 자동 등록
  await admin.goto("/delivery/products?q=NEW-PN-002");
  await expect(admin.getByTestId("products")).toContainText("자동 등록");
});

test("납품확인서 권한: 조회는 이력만, 영업은 작성만, 삭제는 관리자", async ({ browser }) => {
  const viewer = await login(browser, "viewer");
  await viewer.goto("/delivery");
  await expect(viewer).toHaveURL(/\/delivery\/history/);
  const vrow = viewer.getByTestId("history").getByRole("row", { name: /가람대학교/ }).first();
  await expect(vrow.getByRole("link", { name: "상세" })).toBeVisible();
  await expect(vrow.getByRole("link", { name: /수정$/ })).toHaveCount(0);
  await expect(vrow.getByRole("button", { name: /삭제$/ })).toHaveCount(0);
  await viewer.goto("/delivery/products");
  await expect(viewer).toHaveURL(/\/forbidden/);
  expect((await viewer.request.get("/api/delivery/products")).status()).toBe(403);

  const sales = await login(browser, "sales");
  await sales.goto("/delivery/history");
  await expect(sales.getByRole("link", { name: "납품확인서 제작" })).toBeVisible();
  await expect(sales.getByRole("link", { name: "품목 관리" })).toHaveCount(0);
  await expect(sales.getByTestId("history").getByRole("button", { name: /삭제$/ })).toHaveCount(0);

  const admin = await login(browser, "admin");
  await admin.goto("/delivery/history?q=가람");
  admin.once("dialog", (d) => void d.accept());
  await admin.getByTestId("history").getByRole("button", { name: /삭제$/ }).first().click();
  await expect(admin.getByTestId("count")).toContainText("전체 0건");
});
