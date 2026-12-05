import { randomUUID } from "node:crypto";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { parseBookFilter } from "@/modules/ledger/lib";
import { documentSchema, replacePaymentSchema, updateDocumentSchema } from "@/modules/ledger/schema";
import { listDocuments } from "@/modules/ledger/server/queries";
import { createDocument, deleteDocument, getDocumentBalance, registerPartnerPayment, registerPayment, replacePayment, updateDocument } from "@/modules/ledger/server/services";
import { app, close, owner, reset } from "./helpers";

const today = "2026-11-30";
const NO = "20261130-41000000-12345678";
let ctx: { actorId: string; today: string };
let pid: Record<string, string>;
beforeEach(async () => {
  await reset();
  const base = await seedBase(owner);
  ctx = { actorId: base.user.id, today };
  pid = base.partners;
});
afterAll(close);

const raw = (kind: "SALES" | "PURCHASE", partner: string, extra: object = {}) => ({
  kind, partnerId: pid[partner], docDate: "2026-11-01", dueDate: "2026-12-31", taxType: "EXEMPT", lines: [{ itemName: "품목", quantity: 1, unitPrice: "100000" }], ...extra,
});
const doc = (kind: "SALES" | "PURCHASE", partner: string, extra: object = {}) => createDocument(app, documentSchema.parse(raw(kind, partner, extra)), ctx);
const balance = async (id: string) => (await getDocumentBalance(app, id, today))!.balance;
const edit = (paymentId: string, allocations: [string, string][], extra: object = {}) =>
  replacePayment(app, replacePaymentSchema.parse({ paymentId, payDate: today, method: "TRANSFER", memo: "", reason: "오기", idempotencyKey: randomUUID(),
    allocations: allocations.map(([documentId, amount]) => ({ documentId, amount })), ...extra }), ctx);

describe("전자세금계산서 승인번호", () => {
  it("하이픈을 지워 24자리로 저장하고, 형식이 틀리면 거부한다", async () => {
    const d = await doc("SALES", "pB1", { taxInvoiceNo: NO });
    expect(d.taxInvoiceNo).toBe("202611304100000012345678");
    expect(documentSchema.safeParse(raw("SALES", "pB1", { taxInvoiceNo: "1234" })).success).toBe(false);
    expect(documentSchema.safeParse(raw("SALES", "pB1", { taxInvoiceNo: "2026113041000000123456ab" })).success).toBe(false);
    expect((await doc("SALES", "pB1")).taxInvoiceNo).toBe("");
  });

  it("같은 구분 안에서는 중복 금지, 매출·매입 사이는 허용, 삭제한 전표의 번호는 다시 쓸 수 있다", async () => {
    const a = await doc("SALES", "pB1", { taxInvoiceNo: NO });
    await expect(doc("SALES", "pB2", { taxInvoiceNo: NO })).rejects.toThrow(`이미 ${a.docNo} 전표에 등록되어 있습니다`);
    await expect(doc("PURCHASE", "pA1", { taxInvoiceNo: NO })).resolves.toMatchObject({ taxInvoiceNo: "202611304100000012345678" });
    // 자기 자신은 그대로 저장할 수 있다
    const u = await updateDocument(app, updateDocumentSchema.parse({ ...raw("SALES", "pB1", { taxInvoiceNo: NO, memo: "수정" }), id: a.id, version: a.version }), ctx);
    expect(u.memo).toBe("수정");
    // DB 가 최종으로 막는다
    await expect(owner.document.update({ where: { id: (await doc("SALES", "pB2")).id }, data: { taxInvoiceNo: "202611304100000012345678" } })).rejects.toThrow();
    await deleteDocument(app, { id: a.id, version: u.version }, ctx);
    await expect(doc("SALES", "pB2", { taxInvoiceNo: NO })).resolves.toBeTruthy();
  });

  it("승인번호 일부로 검색된다", async () => {
    await doc("SALES", "pB1", { taxInvoiceNo: NO });
    await doc("SALES", "pB1");
    const list = await listDocuments(app, "SALES", parseBookFilter({ q: "41000000-1234" }, () => false), today);
    expect(list.rows.map((r) => r.taxInvoiceNo)).toEqual(["202611304100000012345678"]);
  });
});

describe("수금·지급 수정", () => {
  it("금액을 바꾸면 기존 건은 '수정' 사유로 취소되고 새 건이 등록된다", async () => {
    const d = await doc("PURCHASE", "pA1");
    const p = await registerPayment(app, { documentId: d.id, amount: 30_000n, payDate: "2026-11-10", method: "CASH", memo: "", idempotencyKey: randomUUID() }, ctx);
    const n = await edit(p.id, [[d.id, "40,000"]], { payDate: "2026-11-12" });
    expect(n.id).not.toBe(p.id);
    expect(await balance(d.id)).toBe(60_000n);
    const old = await app.payment.findUniqueOrThrow({ where: { id: p.id } });
    expect(old.cancelReason).toBe("수정: 오기");
    const logs = await app.auditLog.findMany({ where: { entity: "Payment" }, orderBy: { id: "asc" } });
    expect(logs.map((l) => l.action)).toEqual(["CREATE", "CANCEL", "CREATE"]);
    expect(logs[2]!.after).toMatchObject({ replaces: p.id });
    await expect(edit(p.id, [[d.id, "1"]])).rejects.toThrow("이미 취소된 지급");
  });

  it("메모만 바꾸면 취소하지 않고 메모만 고친다. 바뀐 게 없으면 알린다", async () => {
    const d = await doc("SALES", "pB1");
    const p = await registerPayment(app, { documentId: d.id, amount: 10_000n, payDate: today, method: "TRANSFER", memo: "", idempotencyKey: randomUUID() }, ctx);
    const n = await edit(p.id, [[d.id, "10000"]], { memo: "1차" });
    expect(n.id).toBe(p.id);
    expect(n.memo).toBe("1차");
    await expect(edit(p.id, [[d.id, "10000"]], { memo: "1차" })).rejects.toThrow("바뀐 내용이 없습니다");
  });

  it("여러 전표에 나눈 건도 전표별로 고치고, 잔액을 넘거나 다른 전표를 넣으면 아무것도 바뀌지 않는다", async () => {
    const a = await doc("SALES", "pB1");
    const b = await doc("SALES", "pB1");
    const other = await doc("SALES", "pB1");
    const p = await registerPartnerPayment(app, { kind: "SALES", partnerId: pid.pB1!, payDate: today, method: "TRANSFER", memo: "", idempotencyKey: randomUUID(),
      allocations: [{ documentId: a.id, amount: 100_000n }, { documentId: b.id, amount: 20_000n }] }, ctx);
    await expect(edit(p.id, [[a.id, "100000"], [b.id, "100001"]])).rejects.toThrow("넣을 수 있는 금액 100,000원보다 큽니다");
    await expect(edit(p.id, [[a.id, "100000"], [other.id, "1"]])).rejects.toThrow("원래 수금에 없던 전표");
    expect([await balance(a.id), await balance(b.id)]).toEqual([0n, 80_000n]);
    expect((await app.payment.findUniqueOrThrow({ where: { id: p.id } })).canceledAt).toBeNull();
    await edit(p.id, [[a.id, "50,000"], [b.id, "0"]]);
    expect([await balance(a.id), await balance(b.id)]).toEqual([50_000n, 100_000n]);
  });

  it("같은 요청을 두 번 보내도 새 건은 하나만 생긴다", async () => {
    const d = await doc("SALES", "pB1");
    const p = await registerPayment(app, { documentId: d.id, amount: 10_000n, payDate: today, method: "TRANSFER", memo: "", idempotencyKey: randomUUID() }, ctx);
    const i = replacePaymentSchema.parse({ paymentId: p.id, payDate: today, method: "CASH", memo: "", reason: "방법 오기", idempotencyKey: randomUUID(), allocations: [{ documentId: d.id, amount: "10000" }] });
    const [x, y] = await Promise.all([replacePayment(app, i, ctx), replacePayment(app, i, ctx)]);
    expect(x.id).toBe(y.id);
    expect(await app.payment.count({ where: { canceledAt: null } })).toBe(1);
  });
});
