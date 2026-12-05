import { expect, test } from "@playwright/test";
import { createDb } from "../../src/lib/db";
import { login } from "./helpers";

test("10: 앞선 모든 등록·취소가 감사 로그에 남고 관리자 화면에 보인다", async ({ browser }) => {
  const db = createDb(process.env.E2E_OWNER_URL!, 2);
  try {
    const [logs, docs, pays] = [await db.auditLog.findMany(), await db.document.findMany(), await db.payment.findMany()];
    const has = (entity: string, action: string, id: string) => logs.filter((l) => l.entity === entity && l.action === action && l.entityId === id).length;
    expect(docs.length).toBeGreaterThan(0);
    expect(pays.some((p) => p.canceledAt)).toBe(true);
    for (const d of docs) expect(has("Document", "CREATE", d.id), d.docNo).toBe(1);
    for (const p of pays) {
      expect(has("Payment", "CREATE", p.id)).toBe(1);
      expect(has("Payment", "CANCEL", p.id)).toBe(p.canceledAt ? 1 : 0);
    }
    for (const e of ["Partner", "User", "Company", "Report"]) expect(logs.some((l) => l.entity === e), e).toBe(true);
    const dump = JSON.stringify(logs.map((l) => [l.before, l.after]));
    for (const a of await db.account.findMany()) expect(dump).not.toContain(a.password!);

    const page = await login(browser, "admin");
    await page.goto("/settings/audit");
    await expect(page.getByText(`${logs.length}건`)).toBeVisible();
    await page.screenshot({ path: "test-results/desktop-audit.png" });
    await page.getByLabel("작업").selectOption("CANCEL");
    await page.getByRole("button", { name: "조회" }).click();
    await expect(page).toHaveURL(/action=CANCEL/);
    const row = page.getByTestId("audit").locator("tbody tr");
    await expect(row).toHaveCount(pays.filter((p) => p.canceledAt).length);
    await expect(page.getByTestId("audit")).toContainText("입금 착오");
    await page.setViewportSize({ width: 400, height: 800 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  } finally {
    await db.$disconnect();
  }
});

test("감사 로그는 관리자만, 준비 중 화면은 모두 열린다", async ({ browser }) => {
  for (const role of ["accounting", "sales", "viewer"]) {
    const page = await login(browser, role);
    await page.goto("/settings/audit");
    await expect(page.getByRole("heading", { name: "권한이 없습니다" })).toBeVisible();
    await page.goto("/quotes");
    await expect(page.getByRole("heading", { name: "견적서" })).toBeVisible();
  }
});
