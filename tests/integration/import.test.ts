import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { toXlsx } from "@/io/xlsx";
import { templateSheets } from "@/modules/ledger/io/imports";
import { importSchema } from "@/modules/ledger/schema";
import { commitImport, listPartnerRefs, previewImport } from "@/modules/ledger/server/import";
import { getDocumentBalance } from "@/modules/ledger/server/services";
import { app, close, owner, reset } from "./helpers";

const today = "2026-11-30";
let ctx: { actorId: string; today: string };
beforeEach(async () => {
  await reset();
  const base = await seedBase(owner);
  ctx = { actorId: base.user.id, today };
});
afterAll(close);

/** 내려받는 양식 그대로에 줄을 채워 파일로 만든다 */
async function file(type: "documents" | "payments", kind: "SALES" | "PURCHASE", rows: Record<string, string>[]) {
  const [input, ...rest] = templateSheets(type, kind, await listPartnerRefs(app), today);
  const headers = input!.columns.map((c) => c.header);
  const bytes = await toXlsx([{ ...input!, columns: input!.columns.map((c) => ({ ...c, type: "text" as const })), blankRows: 0, rows: rows.map((r) => headers.map((h) => r[h] ?? "")) }, ...rest]);
  return Buffer.from(bytes).toString("base64");
}
const req = (type: "documents" | "payments", kind: "SALES" | "PURCHASE", data: string, commit: boolean, idempotencyKey = randomUUID()) =>
  importSchema.parse({ type, kind, name: "test.xlsx", file: data, commit, idempotencyKey });

describe("엑셀 일괄 등록", () => {
  it("매출 전표: 미리보기는 저장하지 않고, 등록은 묶음별 전표를 만들고 감사 로그(IMPORT)를 남긴다. 같은 요청을 다시 보내도 한 번만 저장", async () => {
    const data = await file("documents", "SALES", [
      { 묶음: "1", 전표일: "2026-11-02", 거래처: "한빛정보통신(주)", 품목명: "스토리지", 수량: "2", 단가: "1,000,000" },
      { 묶음: "1", 전표일: "2026-11-02", 거래처: "한빛정보통신(주)", 품목명: "설치비", 수량: "1", 단가: "300000" },
      { 전표일: "2026-11-03", 거래처: "한빛정보통신(주)", 품목명: "유지보수", 수량: "1", 단가: "100000", 승인번호: "20261103-41000000-00000001" },
    ]);
    const preview = await previewImport(app, req("documents", "SALES", data, false), ctx);
    expect(preview).toMatchObject({ count: 2, issues: [] });
    expect(preview.items.map((i) => [i.rows, i.amount])).toEqual([["4, 5", "2530000"], ["6", "110000"]]);
    expect(await owner.document.count()).toBe(0);

    const key = randomUUID();
    const saved = await commitImport(app, req("documents", "SALES", data, true, key), ctx);
    expect(saved.count).toBe(2);
    expect(await commitImport(app, req("documents", "SALES", data, true, key), ctx)).toEqual(saved);
    const docs = await owner.document.findMany({ orderBy: { docNo: "asc" }, include: { lines: true } });
    expect(docs.map((d) => [d.docNo, d.totalAmount, d.lines.length, d.taxInvoiceNo])).toEqual([
      ["S-2611-001", 2_530_000n, 2, ""], ["S-2611-002", 110_000n, 1, "202611034100000000000001"]]);
    const audit = await owner.auditLog.findMany({ where: { action: "IMPORT" } });
    expect(audit).toHaveLength(1);
    expect(audit[0]!.after).toMatchObject({ count: 2, file: "test.xlsx", refs: ["S-2611-001", "S-2611-002"] });
    expect(await owner.auditLog.count({ where: { action: "CREATE", entity: "Document" } })).toBe(2);
  });

  it("한 줄이라도 틀리면 하나도 저장하지 않는다", async () => {
    const data = await file("documents", "PURCHASE", [
      { 전표일: "2026-11-02", 거래처: "대한스토리지(주)", 품목명: "정상", 수량: "1", 단가: "1000" },
      { 전표일: "2026-11-02", 거래처: "대한스토리지(주)", 품목명: "틀림", 수량: "0", 단가: "1000" },
    ]);
    const preview = await previewImport(app, req("documents", "PURCHASE", data, false), ctx);
    expect(preview.issues).toEqual([{ row: 5, column: "수량", message: expect.stringContaining("1 이상") }]);
    await expect(commitImport(app, req("documents", "PURCHASE", data, true), ctx)).rejects.toThrow(/하나도 등록하지 않았습니다/);
    expect(await owner.document.count()).toBe(0);
  });

  it("수금: 전표번호가 있으면 그 전표, 없으면 오래된 전표부터 나눠 결제를 만든다", async () => {
    const docs = await file("documents", "SALES", [
      { 전표일: "2026-10-01", 거래처: "한빛정보통신(주)", 품목명: "a", 수량: "1", 단가: "1000", 과세구분: "면세", 만기: "2026-10-31" },
      { 전표일: "2026-11-01", 거래처: "한빛정보통신(주)", 품목명: "b", 수량: "1", 단가: "500", 과세구분: "면세", 만기: "2026-11-30" },
    ]);
    await commitImport(app, req("documents", "SALES", docs, true), ctx);
    const [a, b] = await owner.document.findMany({ orderBy: { docNo: "asc" } });
    const pays = await file("payments", "SALES", [
      { 수금일: "2026-11-20", 거래처: "한빛정보통신(주)", 수금액: "1,200" },
      { 수금일: "2026-11-21", 거래처: "한빛정보통신(주)", 수금액: "100", 전표번호: b!.docNo, 방법: "현금" },
    ]);
    expect((await previewImport(app, req("payments", "SALES", pays, false), ctx)).items.map((i) => i.summary)).toEqual([`${a!.docNo}, ${b!.docNo}`, b!.docNo]);
    expect((await commitImport(app, req("payments", "SALES", pays, true), ctx)).count).toBe(2);
    expect((await getDocumentBalance(app, a!.id, today))!.balance).toBe(0n);
    expect((await getDocumentBalance(app, b!.id, today))!.balance).toBe(200n);
    expect((await owner.payment.findMany({ orderBy: { payDate: "asc" } })).map((p) => [p.kind, p.amount, p.method])).toEqual([["RECEIPT", 1200n, "TRANSFER"], ["RECEIPT", 100n, "CASH"]]);
    // 남은 잔액(200)보다 큰 지급은 미리보기에서 막힌다
    const over = await file("payments", "SALES", [{ 수금일: "2026-11-30", 거래처: "한빛정보통신(주)", 수금액: "201" }]);
    expect((await previewImport(app, req("payments", "SALES", over, false), ctx)).issues).toHaveLength(1);
  });
});
