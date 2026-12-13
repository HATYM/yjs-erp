import { expect, test } from "@playwright/test";
import { login } from "./helpers";

test.describe.configure({ mode: "serial" });

test("회의록: 영업 메뉴 순서, 작성(검증·할 일) → 보기·인쇄 → 목록 조건 → 수정", async ({ browser }) => {
  const page = await login(browser, "sales");
  // 왼쪽 메뉴: 영업 › 견적요청 → 견적서 → 납품확인서 → 회의록
  const nav = page.getByRole("navigation", { name: "메뉴" });
  const links = await nav.getByRole("link").allInnerTexts();
  const i = links.findIndex((t) => t.includes("견적요청"));
  expect(links.slice(i, i + 4).map((t) => t.replace("준비 중", "").trim())).toEqual(["견적요청", "견적서", "납품확인서", "회의록"]);
  await nav.getByRole("link", { name: "회의록" }).click();
  await expect(page.getByRole("heading", { name: "회의록", level: 1 })).toBeVisible();
  await expect(page.getByTestId("meetings")).toContainText("조회된 회의록이 없습니다.");

  // 참석자 목록(체크박스): 여러 명을 쉼표로 한 번에 추가, 이미 있는 이름은 건너뜀, 순서 바꾸기
  await page.getByRole("link", { name: "참석자 목록" }).click();
  await expect(page.getByRole("heading", { name: "참석자 목록", level: 1 })).toBeVisible();
  const addForm = page.getByRole("form", { name: "참석자 추가" });
  await addForm.getByRole("button", { name: "추가" }).click();
  await expect(addForm.getByText("추가할 이름을 입력하세요.")).toBeVisible();
  await addForm.getByLabel("이름 (여러 명은 쉼표로 구분)").fill("가참석, SALES, 나참석");
  await addForm.getByRole("button", { name: "추가" }).click();
  await expect(addForm.getByRole("status")).toContainText("3명 추가");
  await addForm.getByLabel("이름 (여러 명은 쉼표로 구분)").fill("sales, 다참석");
  await addForm.getByRole("button", { name: "추가" }).click();
  await expect(addForm.getByRole("status")).toContainText("1명 추가, 이미 있는 1명은 건너뜀");
  await page.getByLabel("나참석 순서").fill("0");
  await page.getByRole("row", { name: /나참석/ }).getByRole("button", { name: "저장" }).click();
  await expect(page.getByTestId("members").getByRole("textbox", { name: /이름$/ }).first()).toHaveValue("나참석");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "다참석 삭제" }).click();
  await expect(page.getByLabel("다참석 이름")).toHaveCount(0);
  await page.getByRole("link", { name: "회의록 목록" }).click();

  await page.getByRole("link", { name: "+ 회의록 작성" }).click();
  await expect(page.getByRole("heading", { name: "회의록 작성", level: 1 })).toBeVisible();
  const attendees = page.getByLabel("참석자", { exact: true });
  await expect(attendees).toHaveValue("SALES"); // 로그인한 사람
  const checks = page.getByTestId("attendee-checks");
  await expect(checks.getByRole("checkbox", { name: "SALES" })).toBeChecked();
  await checks.getByRole("checkbox", { name: "전체" }).check();
  await expect(attendees).toHaveValue("나참석, 가참석, SALES"); // 목록 순서
  await checks.getByRole("checkbox", { name: "가참석" }).uncheck();
  await expect(checks.getByRole("checkbox", { name: "전체" })).not.toBeChecked();
  await expect(attendees).toHaveValue("나참석, SALES");
  await expect(page.getByLabel("거래처")).toHaveCount(0); // 내부 회의만
  const form = page.getByRole("form", { name: "회의록 입력" });
  // 필수 칸·시각 순서·할 일 내용 검증
  await page.getByLabel("시작 시각").fill("14:00");
  await page.getByLabel("종료 시각").fill("13:00");
  await page.getByLabel("할 일 1 담당자").fill("SALES");
  await form.getByRole("button", { name: "등록" }).click();
    await expect(form.getByText("회의 제목을(를) 입력하세요.")).toBeVisible();
  await expect(form.getByText("종료 시각을 시작 시각보다 늦게 입력하세요.")).toBeVisible();
  await expect(form.getByText("할 일 내용을(를) 입력하세요.")).toBeVisible();

  await page.getByLabel("종료 시각").fill("15:30");
  await page.getByLabel("월간").check();
  await page.getByLabel("화상").check();
  await page.getByLabel("장소").fill("Teams");
  await page.getByLabel("회의 제목").fill("E2E 12월 월간 영업 회의");
  await attendees.fill("나참석, SALES, 홍길동 주임"); // 목록에 없는 사람은 직접 입력
  await page.getByLabel("안건").fill("용량 산정\n일정");
  await page.getByLabel("논의 내용").fill("현재 사용률 80%.\n내년 1분기 증설 희망.");
  await page.getByLabel("결정 사항").fill("12/20까지 견적 제출");
  await page.getByLabel("할 일 1 내용").fill("견적서 발송");
  await page.getByLabel("할 일 1 기한").fill("2026-12-20");
  await page.getByRole("button", { name: "+ 할 일 추가" }).click();
  await page.getByLabel("할 일 2 내용").fill("데모 장비 준비");
  await page.getByRole("button", { name: "+ 할 일 추가" }).click(); // 빈 줄은 저장하지 않는다
  await page.getByLabel("다음 회의 일자").fill("2027-01-05");
  await form.getByRole("button", { name: "등록" }).click();

  await expect(page).toHaveURL(/\/meetings\/[0-9a-f-]{36}\?saved=1$/);
  await expect(page.getByRole("status")).toContainText("회의록을 저장했습니다.");
  const sheet = page.getByTestId("meeting-sheet").first();
  await expect(sheet).toContainText("E2E 12월 월간 영업 회의");
  await expect(sheet.getByRole("heading", { level: 1 })).toHaveText("월간 회의록");
  await expect(sheet).toContainText("2026-");
  await expect(sheet).toContainText("14:00–15:30");
  await expect(sheet).toContainText("화상");
  await expect(sheet.getByTestId("tasks").getByRole("row")).toHaveCount(3); // 머리글 + 2줄
  await expect(page).toHaveTitle(/월간 회의록 E2E 12월 월간 영업 회의/);
  await page.screenshot({ path: "test-results/meeting-view.png", fullPage: true });
  // 인쇄: 메뉴·버튼 없이 회의록 사본만
  await page.emulateMedia({ media: "print" });
  await expect(page.locator("[data-print-root]")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "메뉴" })).toBeHidden();
  await page.screenshot({ path: "test-results/meeting-print.png", fullPage: true });
  await page.emulateMedia({ media: "screen" });

  // 목록: 할 일 미완료 표시와 조건(주소에 남는다)
  await page.getByRole("link", { name: "목록" }).click();
  const row = page.getByTestId("meetings").getByRole("row", { name: /E2E 12월 월간 영업 회의/ });
  await expect(row).toContainText("미완료 2/2");
  await expect(row).toContainText("SALES");
  await page.getByLabel("검색어").fill("데모 장비");
  await page.getByLabel("회의 종류").selectOption("월간");
  await page.getByLabel("미완료 할 일 있음").check();
  await page.getByRole("button", { name: "조회" }).click();
  await expect(page).toHaveURL(/q=%EB%8D%B0%EB%AA%A8/);
  await expect(page).toHaveURL(/open=1/);
  await expect(page).toHaveURL(/kind=%EC%9B%94%EA%B0%84/);
  await expect(page.getByTestId("count")).toContainText("전체 1건");
  await page.getByLabel("검색어").fill("없는검색어");
  await page.getByRole("button", { name: "조회" }).click();
  await expect(page.getByTestId("count")).toContainText("전체 0건");
  await page.getByRole("link", { name: "초기화" }).click();

  // 수정: 할 일 완료 체크
  await page.getByRole("link", { name: /E2E 12월 월간 영업 회의 수정$/ }).click();
  await expect(page.getByRole("heading", { name: "회의록 수정", level: 1 })).toBeVisible();
  await expect(page.getByLabel("할 일 2 내용")).toHaveValue("데모 장비 준비");
  await expect(page.getByLabel("할 일 3 내용")).toHaveCount(0);
  await page.getByLabel("할 일 1 완료").check();
  await page.getByLabel("결정 사항").fill("12/20까지 견적 제출, 데모는 1월");
  await page.getByRole("button", { name: "수정 저장" }).click();
  await expect(page.getByRole("status")).toContainText("회의록을 저장했습니다.");
  await expect(page.getByTestId("meeting-sheet").first()).toContainText("데모는 1월");
  await expect(page.getByTestId("meeting-sheet").first()).toContainText("최종 수정 SALES");
  await page.goto("/meetings");
  await expect(page.getByTestId("meetings").getByRole("row", { name: /E2E 12월 월간 영업 회의/ })).toContainText("미완료 1/2");
  await page.screenshot({ path: "test-results/meeting-list.png", fullPage: true });
});

test("회의록 권한: 조회는 보기만, 남의 회의록 삭제는 관리자, 작성자는 자기 것 삭제", async ({ browser }) => {
  const viewer = await login(browser, "viewer");
  await viewer.getByRole("navigation", { name: "메뉴" }).getByRole("link", { name: "회의록" }).click();
  await expect(viewer.getByRole("link", { name: "+ 회의록 작성" })).toHaveCount(0);
  const vrow = viewer.getByTestId("meetings").getByRole("row", { name: /E2E 12월 월간 영업 회의/ });
  await expect(vrow.getByRole("link", { name: "보기" })).toBeVisible();
  await expect(vrow.getByRole("link", { name: /수정$/ })).toHaveCount(0);
  await expect(vrow.getByRole("button", { name: /삭제$/ })).toHaveCount(0);
  await viewer.goto("/meetings/new");
  await expect(viewer).toHaveURL(/\/forbidden/);

  const accounting = await login(browser, "accounting");
  await accounting.goto("/meetings");
  const arow = accounting.getByTestId("meetings").getByRole("row", { name: /E2E 12월 월간 영업 회의/ });
  await expect(arow.getByRole("link", { name: /수정$/ })).toBeVisible();
  await expect(arow.getByRole("button", { name: /삭제$/ })).toHaveCount(0); // 작성자가 아님

  const sales = await login(browser, "sales");
  await sales.goto("/meetings");
  await sales.getByTestId("meetings").getByRole("link", { name: "보기" }).first().click();
  sales.once("dialog", (d) => void d.accept());
  await sales.getByRole("button", { name: /삭제$/ }).click();
  await expect(sales).toHaveURL(/\/meetings$/);
  await expect(sales.getByTestId("count")).toContainText("전체 0건");
});
