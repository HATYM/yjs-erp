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
  // 품목 엑셀 양식: SKU(P/N)·Description
  const [ptpl] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "엑셀 양식" }).click()]);
  expect(ptpl.suggestedFilename()).toMatch(/^품목등록양식_/);
  const pbook = new ExcelJS.Workbook();
  await pbook.xlsx.readFile(await ptpl.path());
  const pheads = pbook.worksheets[0]!.getRow(3).values as unknown[];
  expect(pheads.filter(Boolean)).toEqual(["SKU(P/N)", "Description"]);

  // 거래처 관리: 보내는 담당자 목록, 거래처 엑셀 양식으로 올리기
  await admin.goto("/delivery/contacts");
  const senderForm = admin.getByRole("form", { name: "보내는 담당자 입력" });
  for (const [name, phone] of [["ACCOUNTING", "010-1111-2222"], ["E2E영업", "010-3333-4444"]]) {
    await senderForm.getByLabel("담당자 이름").fill(name!);
    await senderForm.getByLabel("연락처").fill(phone!);
    await senderForm.getByRole("button", { name: "추가" }).click();
    await expect(admin.getByTestId("senders")).toContainText(name!);
  }
  // 주소 검색: 승인키(JUSO_KEY)가 없으면 원인과 해결 방법을 보여 주고 직접 입력할 수 있다
  const cform = admin.getByRole("form", { name: "거래처 입력" });
  await cform.getByRole("button", { name: "주소 검색" }).click();
  const dlg = admin.getByRole("dialog", { name: "주소 검색" });
  await expect(dlg.getByText("이렇게 검색해보세요!")).toBeVisible();
  await dlg.getByLabel("주소 검색어").fill("정자일로 95");
  await dlg.getByRole("button", { name: "검색" }).click();
  await expect(dlg.getByRole("alert")).toContainText("JUSO_KEY");
  // 주소 창의 검색은 바깥 거래처 입력 폼을 제출하지 않는다(필수 칸 오류가 생기지 않음)
  await expect(cform.getByText("회사명을(를) 입력하세요.")).toHaveCount(0);
  // 신규 입력 중 주소가 비어 있으면 '현재 주소 그대로 저장'은 누를 수 없다
  await expect(dlg.getByRole("button", { name: "현재 주소 그대로 저장" })).toBeDisabled();
  await admin.screenshot({ path: "test-results/delivery-address.png" });
  await dlg.getByRole("button", { name: "닫기" }).click();
  await expect(dlg).toHaveCount(0);
  const [ctpl] = await Promise.all([admin.waitForEvent("download"), admin.getByRole("link", { name: "엑셀 양식" }).click()]);
  expect(ctpl.suggestedFilename()).toMatch(/^거래처등록양식_/);
  const cbook = new ExcelJS.Workbook();
  await cbook.xlsx.readFile(await ctpl.path());
  const cws = cbook.worksheets[0]!;
  expect((cws.getRow(3).values as unknown[]).filter(Boolean)).toEqual(["회사명", "주소", "담당자", "직함", "연락처"]);
  cws.getRow(4).values = ["넥스트소프트", "서울시 마포구 월드컵로 1", "박담당", "과장", "02-555-0000"];
  cws.getRow(5).values = ["", "회사명 없는 줄", "", "", ""];
  // 거래처 등록: 다섯 칸 필수, 연락처 010- 기본·숫자만 입력해도 하이픈
  await expect(cform.getByLabel("연락처")).toHaveValue("010-");
  await cform.getByLabel("연락처").fill("01098765432");
  await expect(cform.getByLabel("연락처")).toHaveValue("010-9876-5432");
  await cform.getByLabel("회사명").fill("필수확인");
  await cform.getByRole("button", { name: "등록", exact: true }).click();
  await expect(cform.getByText("주소을(를) 입력하세요.")).toBeVisible();
  await expect(cform.getByText("직함을(를) 입력하세요.")).toBeVisible();
  await admin.screenshot({ path: "test-results/delivery-contacts.png", fullPage: true });
  const [chooser] = await Promise.all([admin.waitForEvent("filechooser"), admin.getByRole("button", { name: "엑셀 업로드" }).click()]);
  await chooser.setFiles({ name: "contacts.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await cbook.xlsx.writeBuffer()) });
  await expect(admin.getByRole("status").filter({ hasText: /새로 등록/ })).toContainText("1개 중 1개 새로 등록");
  await expect(admin.getByTestId("contacts")).toContainText("넥스트소프트");
  // 거래처 수정: '수정 저장' 버튼 없이 주소 검색 창에서 저장(주소를 안 바꾸면 현재 주소 그대로 저장)
  await admin.getByRole("link", { name: /넥스트소프트.* 수정$/ }).click();
  await expect(cform.getByLabel("직함")).toHaveValue("과장");
  await expect(cform.getByRole("button", { name: "수정 저장" })).toHaveCount(0);
  await cform.getByLabel("직함").fill("차장");
  await cform.getByRole("button", { name: "주소 검색·저장" }).click();
  await expect(dlg.getByText("서울시 마포구 월드컵로 1")).toBeVisible();
  await dlg.getByRole("button", { name: "현재 주소 그대로 저장" }).click();
  await expect(dlg).toHaveCount(0);
  await expect(cform.getByRole("button", { name: "등록", exact: true })).toBeVisible();
  await expect(admin.getByTestId("contacts").getByRole("row", { name: /넥스트소프트/ })).toContainText("차장");
  // 복사: 그 거래처 값을 채운 새 등록 화면, 바꿔서 등록하면 원본은 그대로
  await admin.getByRole("link", { name: /넥스트소프트.* 복사$/ }).click();
  await expect(admin.getByText("거래처 등록 (복사)")).toBeVisible();
  await expect(cform.getByLabel("회사명")).toHaveValue("넥스트소프트");
  await expect(cform.getByLabel("주소", { exact: true })).toHaveValue("서울시 마포구 월드컵로 1");
  await expect(cform.getByLabel("연락처")).toHaveValue("02-555-0000");
  await cform.getByLabel("회사명").fill("복사상사");
  await cform.getByRole("button", { name: "등록", exact: true }).click();
  await expect(admin.getByText("거래처 등록 (복사)")).toHaveCount(0);
  await expect(admin.getByTestId("contacts").getByRole("row", { name: /복사상사/ })).toContainText("차장");
  await expect(admin.getByTestId("contacts").getByRole("row", { name: /넥스트소프트/ })).toHaveCount(1);

  const page = await login(browser, "accounting");
  // 왼쪽 메뉴: 영업 › 견적요청 · 견적서 아래 납품확인서
  const nav = page.getByRole("navigation").first();
  const links = await nav.getByRole("link").allInnerTexts();
  const i = links.findIndex((t) => t.includes("견적서"));
  expect(links[i + 1]).toContain("납품확인서");
  await nav.getByRole("link", { name: "납품확인서" }).click();
  await expect(page.getByRole("heading", { name: "납품확인서 입력", level: 1 })).toBeVisible();
  await expect(page.getByLabel("담당자", { exact: true }).first()).toHaveValue("ACCOUNTING");
  await expect(page.getByLabel("연락처").first()).toHaveValue("010-1111-2222");
  await expect(page.getByLabel("회사 주소")).not.toBeEditable(); // 용진솔루션이면 기본 주소
  // 작성 화면에서도 거래처 엑셀 양식·올리기(경리는 품목 없음)
  await page.getByText("엑셀로 한 번에 등록").click();
  await expect(page.getByLabel("거래처 엑셀 파일")).toBeVisible();
  await expect(page.getByLabel("품목 엑셀 파일", { exact: true })).toHaveCount(0);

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
  // 비고/Serial Number, 미리보기 제목, 출력 옵션(용지 · 취급주의). 절취선 옵션은 없다(용지 전체에 인쇄)
  await expect(page.getByRole("checkbox", { name: "중앙 절취선" })).toHaveCount(0);
  await page.getByLabel("2행 비고/Serial Number").fill("SN-E2E-9");
  await expect(page.getByTestId("paper-lines")).toContainText("SN-E2E-9");
  await expect(page.getByTestId("paper-zoom").getByRole("heading", { name: "납품확인서" })).toBeVisible();
  const paperTitle = await page.getByTestId("paper-zoom").getByRole("heading", { name: "납품확인서" }).evaluate((e) => { const c = getComputedStyle(e); return [c.fontSize, c.fontWeight, c.textAlign, c.fontFamily.includes("Malgun")]; });
  expect(paperTitle).toEqual(["18.6667px", "700", "center", true]);
  await expect(page.getByRole("img", { name: "취급주의" })).toBeVisible();
  await page.getByRole("checkbox", { name: "취급주의" }).uncheck();
  await expect(page.getByRole("img", { name: "취급주의" })).toHaveCount(0);
  const sheetHeight = async () => (await page.getByTestId("paper-zoom").locator("[data-sheet]").first().boundingBox())!.height;
  const a4Height = await sheetHeight();
  await page.getByLabel("용지").selectOption("A5");
  expect(Math.round((a4Height / await sheetHeight()) * 10) / 10).toBe(2); // A4 세로 297mm, A5 가로 148.5mm
  await page.screenshot({ path: "test-results/delivery-a5.png", fullPage: true });
  await page.getByLabel("용지").selectOption("A4");
  await page.getByRole("checkbox", { name: "취급주의" }).check();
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
  expect([ws.getCell("C15").value, ws.getCell("C16").value, ws.getCell("E8").value, ws.getCell("F9").value, ws.getCell("G9").value, ws.getCell("H9").value, ws.getCell("C12").value, ws.getCell("C2").value])
    .toEqual(["가람대학교 정보전산원", "홍길동 주임", "E2E-PN-001", "새 품목 설치비", 2, "SN-E2E-9", "택배", "납품확인서"]);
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
  await page.getByLabel("거래처 검색").fill("가람");
  await page.getByRole("button", { name: "검색", exact: true }).click();
  await page.getByTestId("recipients").getByRole("button", { name: /가람대학교/ }).click();
  await expect(page.getByLabel("직함")).toHaveValue("주임");

  // 입력해서 불러오기: 받는 곳 담당자 이름 → 거래처 전체, 보내는 담당자 콤보박스 → 연락처, 직접입력 회사 → 거래처 주소, Description → P/N
  await page.goto("/delivery");
  await page.getByLabel("담당자", { exact: true }).last().fill("홍길");
  await page.getByRole("listbox", { name: "거래처" }).getByRole("option", { name: /가람대학교/ }).click();
  await expect(page.getByLabel("직함")).toHaveValue("주임");
  await expect(page.getByLabel("주소", { exact: true })).toHaveValue("서울시 강남구 테헤란로 1");
  await page.getByLabel("회사명", { exact: true }).last().fill("넥스트");
  await page.getByRole("listbox", { name: "거래처" }).getByRole("option", { name: /넥스트소프트/ }).click();
  await expect(page.getByLabel("직함")).toHaveValue("차장"); // 거래처 관리에서 과장 → 차장으로 수정함
  const sender = page.getByLabel("담당자", { exact: true }).first();
  await sender.selectOption("E2E영업");
  await expect(page.getByLabel("연락처").first()).toHaveValue("010-3333-4444");
  await sender.selectOption("직접입력");
  // 담당자 직접입력을 고르면 회사명도 직접입력으로 바뀐다(주소 입력 가능)
  await expect(page.getByLabel("회사명", { exact: true }).first()).toHaveValue("manual");
  await expect(page.getByLabel("회사 주소")).toBeEditable();
  await page.getByLabel("담당자명 직접입력").fill("외부 담당");
  await page.getByLabel("회사명 직접입력").fill("넥스트소");
  await page.getByRole("listbox", { name: "거래처" }).getByRole("option", { name: /넥스트소프트/ }).click();
  await expect(page.getByLabel("회사 주소")).toHaveValue("서울시 마포구 월드컵로 1");
  await page.getByLabel("회사 주소").fill("서울시 마포구 월드컵로 2");
  await expect(page.getByTestId("paper-zoom")).toContainText("서울시 마포구 월드컵로 2");
  // 회사명·담당자 모두 직접입력이면 담당자 이름으로 거래처 DB를 찾아 회사명·주소·연락처를 채운다
  await expect(sender).toHaveValue("manual");
  await page.getByLabel("담당자명 직접입력").fill("홍길");
  await page.getByRole("listbox", { name: "거래처" }).getByRole("option", { name: /가람대학교/ }).click();
  await expect(page.getByLabel("회사명 직접입력")).toHaveValue(/^가람대학교/);
  await expect(page.getByLabel("회사 주소")).toHaveValue("서울시 강남구 테헤란로 1");
  await expect(page.getByLabel("담당자명 직접입력")).toHaveValue("홍길동");
  await page.screenshot({ path: "test-results/delivery-sender.png" });
  await page.getByLabel("1행 Description").fill("스토리지 2TB");
  await page.getByRole("option", { name: /E2E-PN-001/ }).click();
  await expect(page.getByLabel("1행 SKU")).toHaveValue("E2E-PN-001");

  // 품목이 한 장을 넘으면 다음 장에 품목 표를 이어 싣고, 아래에 보내는 회사명 · 쪽 번호
  await expect(page.getByTestId("paper-footer")).toHaveCount(0);
  for (let n = 0; n < 29; n++) await page.getByRole("button", { name: "+ 제품 추가" }).click();
  for (let n = 1; n <= 30; n++) await page.getByLabel(`${n}행 Description`, { exact: true }).fill(`긴 품목 설명 ${n} `.repeat(4));
  const pages = Number(await page.locator("[data-pages]").getAttribute("data-pages"));
  expect(pages).toBeGreaterThanOrEqual(2);
  const footers = page.getByTestId("paper-footer");
  await expect(footers).toHaveCount(pages);
  await expect(footers.first()).toHaveText(`가람대학교 정보전산원1 / ${pages}`);
  await expect(footers.last()).toContainText(`${pages} / ${pages}`);
  await expect(page.locator("[data-pages] tr[data-line]")).toHaveCount(30); // 줄이 빠지거나 겹치지 않음
  // 순서: 보내는 곳(첫 장) → 납품품목 → 배송 정보 · 받는 곳(마지막 장)
  const sheets = page.locator("[data-pages] [data-sheet]");
  await expect(sheets.first()).toContainText("보내는 곳");
  await expect(sheets.first()).not.toContainText("받는 곳");
  await expect(sheets.last()).toContainText("받는 곳");
  await expect(sheets.last()).toContainText("B O X");
  await expect(page.getByRole("alert").filter({ hasText: "한 장을 넘습니다" })).toHaveCount(0);
  await page.screenshot({ path: "test-results/delivery-pages.png", fullPage: true });
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-print-root] [data-sheet]")).toHaveCount(pages);
  await expect(page.locator("[data-print-root]")).toBeVisible();
  await expect(page.getByTestId("paper-zoom")).toBeHidden();
  const pdf = (await page.pdf({ preferCSSPageSize: true, path: "test-results/delivery-pages.pdf" })).toString("latin1");
  expect(pdf.match(/\/Type\s*\/Page[^s]/g)).toHaveLength(pages); // 인쇄하면 미리보기와 같은 장수
  await page.emulateMedia({ media: "screen" });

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
  await viewer.goto("/delivery/contacts");
  await expect(viewer).toHaveURL(/\/forbidden/);
  expect((await viewer.request.get("/api/delivery/template/contacts")).status()).toBe(403);

  const sales = await login(browser, "sales");
  await sales.goto("/delivery/history");
  await expect(sales.getByRole("link", { name: "납품확인서 입력" })).toBeVisible();
  await expect(sales.getByRole("link", { name: "품목 관리" })).toHaveCount(0);
  await sales.getByRole("link", { name: "거래처 관리" }).click();
  await expect(sales.getByTestId("contacts")).toContainText("가람대학교"); // 등록할 때 자동 추가
  await expect(sales.getByRole("button", { name: "선택 삭제" })).toHaveCount(0);
  await sales.goto("/delivery/history");
  await expect(sales.getByTestId("history").getByRole("button", { name: /삭제$/ })).toHaveCount(0);
  // 납품확인서 입력: 납품품목 엑셀 양식 → 올리면 칸이 채워짐(P/N 만 쓰면 품목 DB 의 Description)
  await sales.goto("/delivery");
  await expect(sales.getByRole("heading", { name: "02 납품품목" })).toBeVisible();
  const [ltpl] = await Promise.all([sales.waitForEvent("download"), sales.getByRole("link", { name: "납품품목 엑셀 양식" }).click()]);
  expect(ltpl.suggestedFilename()).toMatch(/^납품품목양식_/);
  const lbook = new ExcelJS.Workbook();
  await lbook.xlsx.readFile(await ltpl.path());
  const lws = lbook.worksheets[0]!;
  expect((lws.getRow(3).values as unknown[]).filter(Boolean)).toEqual(["SKU(P/N)", "Description", "수량", "비고/Serial Number"]);
  lws.getRow(4).values = ["E2E-PN-001", "", "5", "SN-XL-1"];
  lws.getRow(5).values = ["", "엑셀로 올린 품목", "", ""];
  const [lchooser] = await Promise.all([sales.waitForEvent("filechooser"), sales.getByRole("button", { name: "납품품목 엑셀 업로드" }).click()]);
  await lchooser.setFiles({ name: "lines.xlsx", mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", buffer: Buffer.from(await lbook.xlsx.writeBuffer()) });
  await expect(sales.getByRole("status").filter({ hasText: "불러왔습니다" })).toContainText("2개 품목을 불러왔습니다.");
  await expect(sales.getByLabel("1행 Description")).toHaveValue("E2E 테스트 스토리지 2TB");
  await expect(sales.getByLabel("1행 수량")).toHaveValue("5");
  await expect(sales.getByLabel("1행 비고/Serial Number")).toHaveValue("SN-XL-1");
  await expect(sales.getByLabel("2행 Description")).toHaveValue("엑셀로 올린 품목");
  await sales.screenshot({ path: "test-results/delivery-lines.png" });

  const admin = await login(browser, "admin");
  await admin.goto("/delivery/history?q=가람");
  admin.once("dialog", (d) => void d.accept());
  await admin.getByTestId("history").getByRole("button", { name: /삭제$/ }).first().click();
  await expect(admin.getByTestId("count")).toContainText("전체 0건");
});
