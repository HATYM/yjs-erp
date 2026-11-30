import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, test } from "vitest";
import { seedAll } from "../../prisma/seed-data";
import { isDateString } from "@/lib/clock";
import { bookHref, parseBookFilter } from "@/modules/ledger/lib";
import { documentSchema, updateDocumentSchema } from "@/modules/ledger/schema";
import { getDocumentDetail, getPartnerSummary, listDocuments } from "@/modules/ledger/server/queries";
import { cancelPayment, createDocument, deleteDocument, registerPayment, updateDocument, updatePaymentMemo } from "@/modules/ledger/server/services";
import { app, close, owner, reset } from "./helpers";

const today = "2026-11-30";
let s: Awaited<ReturnType<typeof seedAll>>;
let ctx: { actorId: string; today: string };
beforeEach(async () => { await reset(); s = await seedAll(owner); ctx = { actorId: s.user.id, today }; });
afterAll(close);

const filter = (p: Record<string, string> = {}) => parseBookFilter(p, isDateString);
const list = async (kind: "SALES" | "PURCHASE", p = {}) => (await listDocuments(app, kind, filter(p), today)).rows.map((r) => r.docNo);
const edit = (key: string, price: string, extra = {}) => updateDocumentSchema.parse({
  id: s.docs[key]!.id, version: 1, partnerId: s.docs[key]!.partnerId, docDate: "2026-10-08", dueDate: "2026-12-31", lines: [{ itemName: "수정", quantity: 1, unitPrice: price }], ...extra,
});

describe("목록", () => {
  test.each([
    ["all", ["S-2611-002", "S-2611-001", "S-2610-001", "S-2609-003"]], ["unpaid", ["S-2611-002", "S-2611-001", "S-2610-001"]],
    ["OPEN", ["S-2611-002"]], ["PARTIAL", ["S-2611-001"]], ["OVERDUE", ["S-2610-001"]], ["DONE", ["S-2609-003"]],
  ])("상태 %s", async (status, want) => expect(await list("SALES", { status })).toEqual(want));
  it("검색은 대소문자를 구분하지 않고 %와 _를 글자로 다룬다", async () => {
    expect(await list("SALES", { q: "dl380" })).toEqual(["S-2611-001"]);
    expect(await list("SALES", { q: "한빛" })).toEqual(["S-2610-001", "S-2609-003"]);
    for (const q of ["%", "_", "\\", "'; DROP TABLE x;--"]) expect(await list("SALES", { q })).toEqual([]);
  });
  it("거래처·기간·정렬", async () => {
    expect(await list("SALES", { partner: s.partners.pB2 })).toEqual(["S-2611-001"]);
    expect(await list("SALES", { from: "2026-10-15", to: "2026-11-03" })).toEqual(["S-2611-001", "S-2610-001"]);
    expect(await list("SALES", { sort: "balance", dir: "asc" })).toEqual(["S-2609-003", "S-2610-001", "S-2611-002", "S-2611-001"]);
  });
  it("페이지를 나누고, 범위를 넘으면 마지막 쪽", async () => {
    const r = await listDocuments(app, "SALES", filter({ page: "99" }), today, 3);
    expect([r.page, r.pages, r.count, r.rows.length]).toEqual([2, 2, 4, 1]);
  });
  it("요약 합계 = 목록 합계", async () => {
    const rows = await getPartnerSummary(app, "SALES", today);
    expect(rows.map((r) => [r.name, r.balance, r.overdue])).toEqual([
      ["가람대학교 정보전산원", 35_200_000n, 0n], ["미래데이터센터(주)", 36_920_000n, 0n], ["한빛정보통신(주)", 25_000_000n, 25_000_000n]]);
  });
  it("잘못된 주소 값은 기본값으로 바꾸고, 조건을 바꾸면 1쪽으로", () => {
    expect(filter({ status: "x", partner: "x", sort: "x;--", page: "-1", from: "2026-13-01" })).toEqual(filter());
    expect(bookHref("SALES", filter({ page: "3" }), { status: "OPEN" })).toBe("/ar?status=OPEN");
    expect(bookHref("SALES", filter({ page: "3" }), { page: 3, doc: "x" })).toBe("/ar?page=3&doc=x");
  });
});

describe("전표 수정·삭제", () => {
  it("결제액보다 작게 줄일 수 없고, 같은 값까지는 가능", async () => {
    await expect(updateDocument(app, edit("d1", "27272726"), ctx)).rejects.toMatchObject({ code: "BELOW_PAID" });
    await updateDocument(app, edit("d1", "27272728"), ctx); // 30,000,000
    expect(await getDocumentDetail(app, "PURCHASE", s.docs.d1!.id, today)).toMatchObject({ balance: 0n, status: "DONE", version: 2, supply: 27_272_728n });
  });
  it("동시에 수정하면 한 명만 성공하고, 감사 로그에 전·후 값이 남는다", async () => {
    const r = await Promise.allSettled([updateDocument(app, edit("d5", "100"), ctx), updateDocument(app, edit("d5", "200"), ctx)]);
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
    expect(r.find((x) => x.status === "rejected")).toMatchObject({ reason: { code: "CONFLICT" } });
    const [log] = await owner.auditLog.findMany();
    expect(log).toMatchObject({ action: "UPDATE", before: { supplyAmount: "12400000", lines: [{ itemName: "25G 스위치 및 광모듈" }] }, after: { lines: [{ itemName: "수정" }] } });
  });
  it("수정과 결제가 동시에 와도 잔액이 음수가 되지 않는다", async () => {
    await Promise.allSettled([
      updateDocument(app, edit("d5", "1000", { docDate: "2026-11-05" }), ctx),
      registerPayment(app, { documentId: s.docs.d5!.id, amount: 13_640_000n, payDate: today, method: "CASH", memo: "", idempotencyKey: randomUUID() }, ctx),
    ]);
    expect((await getDocumentDetail(app, "PURCHASE", s.docs.d5!.id, today))!.balance).toBeGreaterThanOrEqual(0n);
  });
  it("결제 이력이 있으면 거래처 변경 불가, 전표일은 첫 결제일보다 늦을 수 없다", async () => {
    await expect(updateDocument(app, edit("d1", "40000000", { partnerId: s.partners.pA2 }), ctx)).rejects.toMatchObject({ code: "PARTNER_LOCKED" });
    await expect(updateDocument(app, edit("d1", "40000000", { docDate: "2026-11-01" }), ctx)).rejects.toMatchObject({ code: "AFTER_PAYMENT" });
    await updateDocument(app, edit("d5", "1", { partnerId: s.partners.pA2 }), ctx);
  });
  it("매입 전표의 거래처를 매출처로 바꿀 수 없다", () =>
    expect(updateDocument(app, edit("d5", "1", { partnerId: s.partners.pB1 }), ctx)).rejects.toMatchObject({ code: "PARTNER_TYPE" }));
  it("결제가 있으면 삭제 불가, 취소 후 삭제하면 목록에서 빠지고 이력은 남는다", async () => {
    const id = s.docs.d4!.id;
    await expect(deleteDocument(app, { id, version: 1 }, ctx)).rejects.toMatchObject({ code: "HAS_PAYMENT" });
    const p = await owner.payment.findFirstOrThrow({ where: { memo: "계약금" } });
    await cancelPayment(app, { paymentId: p.id, reason: "착오" }, ctx);
    expect((await getDocumentDetail(app, "SALES", id, today))!.payments[0]).toMatchObject({ canceled: true, cancelReason: "착오", round: null });
    await deleteDocument(app, { id, version: 1 }, ctx);
    expect(await list("SALES")).not.toContain("S-2611-001");
    expect(await owner.document.count({ where: { id } })).toBe(1);
    await expect(registerPayment(app, { documentId: id, amount: 1n, payDate: today, method: "CASH", memo: "", idempotencyKey: randomUUID() }, ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("등록 버튼을 여러 번 눌러도 전표는 한 건", async () => {
    const input = documentSchema.parse({ kind: "SALES", partnerId: s.partners.pB1, docDate: today, dueDate: today, idempotencyKey: randomUUID(), lines: [{ itemName: "x", quantity: 1, unitPrice: "10" }] });
    const r = await Promise.all([1, 2, 3, 4].map(() => createDocument(app, input, ctx)));
    expect(new Set(r.map((d) => d.docNo))).toEqual(new Set(["S-2611-003"]));
  });
  it("메모만 수정할 수 있고 취소한 결제는 수정할 수 없다", async () => {
    const p = await owner.payment.findFirstOrThrow({ where: { memo: "계약금" } });
    await updatePaymentMemo(app, { paymentId: p.id, memo: "새 메모" }, ctx);
    expect((await owner.payment.findUniqueOrThrow({ where: { id: p.id } })).memo).toBe("새 메모");
    await cancelPayment(app, { paymentId: p.id, reason: "x" }, ctx);
    await expect(updatePaymentMemo(app, { paymentId: p.id, memo: "y" }, ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
  it("미수채권 화면에서 매입 전표 주소를 열 수 없다", async () =>
    expect(await getDocumentDetail(app, "SALES", s.docs.d1!.id, today)).toBeNull());
});
