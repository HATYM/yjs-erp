import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { documentSchema, partnerPaymentSchema } from "@/modules/ledger/schema";
import { cancelPayment, createDocument, getDocumentBalance, registerPartnerPayment } from "@/modules/ledger/server/services";
import { getPartnerSummary, listOpenDocuments, listRecentPayments } from "@/modules/ledger/server/queries";
import { listPartners } from "@/modules/partners/server/queries";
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

const doc = (kind: "SALES" | "PURCHASE", partner: string, price: string, docDate: string, dueDate: string) =>
  createDocument(app, documentSchema.parse({ kind, partnerId: pid[partner], docDate, dueDate, lines: [{ itemName: "품목", quantity: 1, unitPrice: price }], taxType: "EXEMPT" }), ctx);
const input = (kind: "SALES" | "PURCHASE", partner: string, allocations: [string, string][], extra = {}) =>
  partnerPaymentSchema.parse({ kind, partnerId: pid[partner], payDate: today, method: "TRANSFER", idempotencyKey: randomUUID(),
    allocations: allocations.map(([documentId, amount]) => ({ documentId, amount })), ...extra });
const balance = async (id: string) => (await getDocumentBalance(app, id, today))!.balance;

describe("수금·지급 등록 메뉴", () => {
  it("한 번의 수금을 여러 전표에 나눠 결제 1건으로 저장하고, 원장 날짜와 최근 내역에 나온다", async () => {
    const a = await doc("SALES", "pB1", "100000", "2026-10-01", "2026-10-31");
    const b = await doc("SALES", "pB1", "50000", "2026-11-01", "2026-11-30");
    expect((await listOpenDocuments(app, "SALES", pid.pB1!, today)).map((d) => d.id)).toEqual([a.id, b.id]);
    const p = await registerPartnerPayment(app, input("SALES", "pB1", [[a.id, "100,000"], [b.id, "20000"]]), ctx);
    expect(p.amount).toBe(120_000n);
    expect(p.kind).toBe("RECEIPT");
    expect([await balance(a.id), await balance(b.id)]).toEqual([0n, 30_000n]);
    expect((await listOpenDocuments(app, "SALES", pid.pB1!, today)).map((d) => d.id)).toEqual([b.id]);
    const recent = await listRecentPayments(app, "SALES", pid.pB1!);
    expect(recent[0]).toMatchObject({ payDate: today, amount: 120_000n, docs: [{ docNo: a.docNo, amount: 100_000n }, { docNo: b.docNo, amount: 20_000n }] });
    const summary = (await getPartnerSummary(app, "SALES", today)).find((s) => s.id === pid.pB1);
    expect(summary).toMatchObject({ lastDocDate: "2026-11-01", lastPayDate: today });
    const partner = (await listPartners(app, { q: "", type: "", inactive: false })).find((r) => r.id === pid.pB1);
    expect(partner).toMatchObject({ lastDocDate: "2026-11-01", lastPayDate: today });
    // 취소하면 두 전표 모두 되돌아가고 최근 결제일에서 빠진다
    await cancelPayment(app, { paymentId: p.id, reason: "착오" }, ctx);
    expect([await balance(a.id), await balance(b.id)]).toEqual([100_000n, 50_000n]);
    expect((await getPartnerSummary(app, "SALES", today)).find((s) => s.id === pid.pB1)!.lastPayDate).toBeNull();
  });

  it("잔액 초과, 다른 거래처 전표, 전표일 이전 날짜, 0원뿐인 입력은 아무것도 저장하지 않는다", async () => {
    const a = await doc("PURCHASE", "pA1", "10000", "2026-11-10", "2026-12-10");
    const other = await doc("PURCHASE", "pA2", "10000", "2026-11-10", "2026-12-10");
    await expect(registerPartnerPayment(app, input("PURCHASE", "pA1", [[a.id, "10001"]]), ctx)).rejects.toThrow("잔액 10,000원보다 큽니다");
    await expect(registerPartnerPayment(app, input("PURCHASE", "pA1", [[other.id, "100"]]), ctx)).rejects.toThrow("이 매입처의 매입 전표가 아닙니다");
    await expect(registerPartnerPayment(app, input("SALES", "pA1", [[a.id, "100"]]), ctx)).rejects.toThrow("전표가 아닙니다");
    await expect(registerPartnerPayment(app, input("PURCHASE", "pA1", [[a.id, "100"]], { payDate: "2026-11-09" }), ctx)).rejects.toThrow("전표일 2026-11-10보다 빠릅니다");
    await expect(registerPartnerPayment(app, input("PURCHASE", "pA1", [[a.id, "0"]]), ctx)).rejects.toThrow("1원 이상");
    await expect(registerPartnerPayment(app, input("PURCHASE", "pA1", [[a.id, "100"]], { payDate: "2026-12-01" }), ctx)).rejects.toThrow("오늘 이후로");
    expect(await app.payment.count()).toBe(0);
  });

  it("같은 요청을 두 번 보내도 한 건만 저장한다", async () => {
    const a = await doc("PURCHASE", "pA1", "10000", "2026-11-10", "2026-12-10");
    const i = input("PURCHASE", "pA1", [[a.id, "4000"]]);
    const [x, y] = await Promise.all([registerPartnerPayment(app, i, ctx), registerPartnerPayment(app, i, ctx)]);
    expect(x.id).toBe(y.id);
    expect(await balance(a.id)).toBe(6_000n);
    const logs = await app.auditLog.findMany({ where: { entity: "Payment" } });
    expect(logs.map((l) => l.action)).toEqual(["CREATE"]);
  });

  it("같은 전표를 두 번 넣으면 입력 단계에서 거부한다", () => {
    const id = randomUUID();
    expect(partnerPaymentSchema.safeParse({ kind: "SALES", partnerId: randomUUID(), payDate: today, method: "CASH", idempotencyKey: randomUUID(),
      allocations: [{ documentId: id, amount: "1" }, { documentId: id, amount: "2" }] }).success).toBe(false);
  });
});
