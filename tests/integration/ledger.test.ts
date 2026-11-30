import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it, test } from "vitest";
import { seedAll, seedBase } from "../../prisma/seed-data";
import { documentStatus } from "@/modules/ledger/lib";
import { documentSchema } from "@/modules/ledger/schema";
import { cancelPayment, createDocument, getDocumentBalance, registerPayment } from "@/modules/ledger/server/services";
import { app, close, owner, reset } from "./helpers";

const today = "2026-11-30";
let ctx: { actorId: string; today: string };
let pid: Record<string, string>;
beforeEach(async () => {
  await reset();
  const base = await seedBase(owner);
  ctx = { actorId: base.user.id, today };
  pid = base.partners;
});
afterAll(close);

const docInput = (kind: "SALES" | "PURCHASE", partner: string, price: string, extra = {}) =>
  documentSchema.parse({ kind, partnerId: pid[partner], docDate: "2026-11-01", dueDate: "2026-12-31", lines: [{ itemName: "품목", quantity: 1, unitPrice: price }], ...extra });
const pay = (documentId: string, amount: bigint, extra = {}) =>
  registerPayment(app, { documentId, amount, payDate: today, method: "TRANSFER", memo: "", idempotencyKey: randomUUID(), ...extra }, ctx);
const state = async (id: string, at = today) => {
  const s = await getDocumentBalance(app, id, at);
  return [s!.balance, s!.status, s!.payCount];
};
const rawPay = (d: { id: string; partnerId: string }, amount: bigint, allocated = amount) =>
  app.payment.create({
    data: {
      kind: "RECEIPT", partnerId: d.partnerId, payDate: new Date(today), amount, method: "CASH", idempotencyKey: randomUUID(),
      createdBy: ctx.actorId, allocations: { create: { documentId: d.id, amount: allocated } },
    },
  });

describe("완료 기준 시나리오", () => {
  it("1~4: 매입 → 분할 지급 → 초과 거부", async () => {
    const d = await createDocument(app, docInput("PURCHASE", "pA1", "40,000,000"), ctx);
    expect(await state(d.id)).toEqual([44_000_000n, "OPEN", 0]);
    await pay(d.id, 20_000_000n);
    expect(await state(d.id)).toEqual([24_000_000n, "PARTIAL", 1]);
    await pay(d.id, 10_000_000n);
    expect(await state(d.id)).toEqual([14_000_000n, "PARTIAL", 2]);
    await expect(pay(d.id, 15_000_000n)).rejects.toThrow("지급액이 잔액 14,000,000원보다 큽니다");
    expect(await state(d.id)).toEqual([14_000_000n, "PARTIAL", 2]);
  });
  it("5~7, 10: 매출 → 부분 수금 → 연체 → 완료, 취소, 감사 로그", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "50000000"), ctx);
    const p = await pay(d.id, 30_000_000n);
    expect(await state(d.id, "2026-12-31")).toEqual([25_000_000n, "PARTIAL", 1]);
    expect(await state(d.id, "2027-01-01")).toEqual([25_000_000n, "OVERDUE", 1]);
    await pay(d.id, 25_000_000n);
    expect(await state(d.id)).toEqual([0n, "DONE", 2]);
    await cancelPayment(app, { paymentId: p.id, reason: "착오" }, ctx);
    expect(await state(d.id)).toEqual([30_000_000n, "PARTIAL", 1]);
    const logs = await app.auditLog.findMany({ orderBy: { id: "asc" } });
    expect(logs.map((l) => `${l.action} ${l.entity}`)).toEqual(["CREATE Document", "CREATE Payment", "CREATE Payment", "CANCEL Payment"]);
  });
});

describe("동시성", () => {
  it("동시 등록 50건의 전표번호가 겹치지도 비지도 않는다", async () => {
    const docs = await Promise.all(Array.from({ length: 50 }, () => createDocument(app, docInput("SALES", "pB1", "1000"), ctx)));
    expect(docs.map((d) => d.docNo).sort()).toEqual(Array.from({ length: 50 }, (_, i) => `S-2611-${String(i + 1).padStart(3, "0")}`));
  });
  it("동시 결제 10건이 잔액을 넘지 못한다", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx); // 1,100원
    const results = await Promise.allSettled(Array.from({ length: 10 }, () => pay(d.id, 400n)));
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(await state(d.id)).toEqual([300n, "PARTIAL", 2]);
  });
  it("같은 요청을 동시에 여러 번 보내도 결제는 한 건", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    const idempotencyKey = randomUUID();
    const r = await Promise.all(Array.from({ length: 5 }, () => pay(d.id, 100n, { idempotencyKey })));
    expect(new Set(r.map((p) => p.id)).size).toBe(1);
    expect(await state(d.id)).toEqual([1000n, "PARTIAL", 1]);
  });
  it("동시 취소는 한 번만 성공", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    const p = await pay(d.id, 100n);
    const r = await Promise.allSettled([1, 2, 3].map(() => cancelPayment(app, { paymentId: p.id, reason: "x" }, ctx)));
    expect(r.filter((x) => x.status === "fulfilled")).toHaveLength(1);
  });
  it("앱 잠금을 건너뛴 동시 결제도 DB가 초과를 막는다", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    await Promise.allSettled(Array.from({ length: 8 }, () => rawPay(d, 400n)));
    const [balance] = await state(d.id);
    expect(balance as bigint).toBeGreaterThanOrEqual(0n);
    expect(await app.payment.count()).toBeGreaterThan(0);
  });
});

describe("업무 규칙", () => {
  test.each([
    ["FUTURE", { payDate: "2026-12-01" }], ["BEFORE_DOCUMENT", { payDate: "2026-10-31" }],
  ])("결제일 %s 거부", async (code, extra) => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    await expect(pay(d.id, 1n, extra)).rejects.toMatchObject({ code });
  });
  it("거래처 유형·비활성·미래 전표일 거부, 실패한 등록은 번호를 쓰지 않는다", async () => {
    await expect(createDocument(app, docInput("SALES", "pA1", "1"), ctx)).rejects.toMatchObject({ code: "PARTNER_TYPE" });
    await expect(createDocument(app, docInput("SALES", "pB1", "1", { docDate: "2026-12-01" }), ctx)).rejects.toMatchObject({ code: "FUTURE_DATE" });
    await expect(createDocument(app, docInput("SALES", "pB1", "1", { vatOverride: "1" }), ctx)).rejects.toMatchObject({ code: "VAT_OVERRIDE" });
    await owner.partner.update({ where: { id: pid.pB1 }, data: { isActive: false } });
    await expect(createDocument(app, docInput("SALES", "pB1", "1"), ctx)).rejects.toMatchObject({ code: "PARTNER_INACTIVE" });
    expect((await createDocument(app, docInput("SALES", "pB2", "1"), ctx)).docNo).toBe("S-2611-001");
  });
  it("여러 품목, 면세, 매입 부가세 수정, 반올림 설정", async () => {
    const lines = [{ itemName: "가", quantity: 3, unitPrice: "5" }, { itemName: "나", quantity: 2, unitPrice: "100" }];
    expect((await createDocument(app, docInput("SALES", "pB1", "1", { lines }), ctx)).totalAmount).toBe(236n);
    expect((await createDocument(app, docInput("SALES", "pB1", "1", { lines, taxType: "EXEMPT" }), ctx)).totalAmount).toBe(215n);
    expect((await createDocument(app, docInput("PURCHASE", "pA1", "1", { lines, vatOverride: "22" }), ctx)).totalAmount).toBe(237n);
    await owner.company.updateMany({ data: { vatRounding: "ROUND" } });
    expect((await createDocument(app, docInput("SALES", "pB1", "1", { lines }), ctx)).totalAmount).toBe(237n);
  });
});

describe("DB 방어선", () => {
  it("결제가 있는 전표는 합계 축소·삭제·거래처 변경 불가", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    await pay(d.id, 1100n);
    const update = (data: object) => app.document.update({ where: { id: d.id }, data });
    await expect(update({ vatAmount: 0n, totalAmount: 1000n })).rejects.toThrow("DOCUMENT_OVERPAID");
    await expect(update({ deletedAt: new Date() })).rejects.toThrow("DELETED_DOCUMENT_PAID");
    await expect(update({ partnerId: pid.pB2 })).rejects.toThrow("PAYMENT_ALLOCATION_MISMATCH");
  });
  it("결제 금액 수정과 취소 되돌리기 거부", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    const p = await pay(d.id, 100n);
    await expect(app.payment.update({ where: { id: p.id }, data: { amount: 1n } })).rejects.toThrow("PAYMENT_IMMUTABLE");
    await cancelPayment(app, { paymentId: p.id, reason: "x" }, ctx);
    await expect(app.payment.update({ where: { id: p.id }, data: { canceledAt: null, canceledBy: null, cancelReason: null } })).rejects.toThrow("PAYMENT_IMMUTABLE");
  });
  it("앱 계정은 감사 로그를 고치거나 지울 수 없고 전표·결제를 삭제할 수 없다", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    await pay(d.id, 1n);
    await expect(app.auditLog.updateMany({ data: { action: "x" } })).rejects.toThrow("42501");
    await expect(app.auditLog.deleteMany()).rejects.toThrow("42501");
    await expect(app.payment.deleteMany()).rejects.toThrow("42501");
    await expect(app.document.deleteMany()).rejects.toThrow("42501");
    expect(await app.auditLog.count()).toBe(2);
  });
  it("배분 합계가 다르거나 품목이 사라지면 거부", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1000"), ctx);
    await expect(rawPay(d, 10n, 9n)).rejects.toThrow("PAYMENT_ALLOCATION_SUM");
    await expect(app.documentLine.deleteMany({ where: { documentId: d.id } })).rejects.toThrow("DOCUMENT_LINE_SUM");
  });
});

describe("시드", () => {
  beforeEach(async () => {
    await reset();
    const s = await seedAll(owner);
    ctx = { actorId: s.user.id, today };
    pid = s.partners;
  });
  it("프로토타입 검산값과 일치", async () => {
    const rows = await app.$queryRaw<{ docNo: string; balance: bigint; status: string }[]>`
      SELECT "docNo", balance, document_status("totalAmount", paid, "dueDate", ${today}::date) AS status FROM document_balance ORDER BY 1`;
    expect(rows.map((r) => [r.docNo, r.balance, r.status])).toEqual([
      ["P-2609-004", 0n, "DONE"], ["P-2610-001", 14_000_000n, "PARTIAL"], ["P-2610-002", 21_800_000n, "PARTIAL"], ["P-2611-001", 13_640_000n, "OPEN"],
      ["S-2609-003", 0n, "DONE"], ["S-2610-001", 25_000_000n, "OVERDUE"], ["S-2611-001", 36_920_000n, "PARTIAL"], ["S-2611-002", 35_200_000n, "OPEN"],
    ]);
    const sum = (p: string) => rows.filter((r) => r.docNo.startsWith(p)).reduce((s, r) => s + r.balance, 0n);
    expect([sum("S"), sum("P")]).toEqual([97_120_000n, 49_440_000n]);
  });
  it("시드 뒤 9월 매출 채번이 기존 S-2609-003 과 겹치지 않는다", async () => {
    const d = await createDocument(app, docInput("SALES", "pB1", "1", { docDate: "2026-09-20" }), ctx);
    expect(d.docNo).toBe("S-2609-004");
  });
  it("SQL 상태 판정 = 순수 함수", async () => {
    for (const total of [1n, 100n]) for (const paid of [0n, 1n, 99n, 100n]) for (const due of ["2026-11-29", today, "2026-12-01"]) {
      if (paid > total) continue;
      const [r] = await app.$queryRaw<{ s: string }[]>`SELECT document_status(${total}::bigint, ${paid}::bigint, ${due}::date, ${today}::date) AS s`;
      expect(r!.s).toBe(documentStatus(total, paid, due, today));
    }
  });
});
