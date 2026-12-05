import { fromDbDate, toDbDate } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { formatWon, MAX_AMOUNT } from "@/lib/money";
import { recordAudit } from "@/modules/audit";
import { calcTotals, checkPayment, documentStatus, formatDocNo, isVatOverrideAllowed, lineSupply, TERMS, type DocKind, type VatRounding } from "../lib";
import type { CancelPaymentInput, DeleteDocumentInput, DocumentInput, PartnerPaymentInput, PaymentInput, PaymentMemoInput, ReplacePaymentInput, UpdateDocumentInput } from "../schema";

// 권한은 검사하지 않는다. 화면과 API 에서는 authorizedAction(Phase 2)을 통해서만 호출할 것.
export type Context = { actorId: string; today: string };

/** 같은 구분(매출·매입) 안에서 승인번호가 겹치는지 확인한다. DB 의 부분 유일 인덱스가 최종 보장 */
async function assertTaxInvoiceFree(tx: Tx, kind: DocKind, taxInvoiceNo: string, exceptId?: string) {
  if (!taxInvoiceNo) return;
  const other = await tx.document.findFirst({ where: { kind, taxInvoiceNo, deletedAt: null, ...(exceptId && { NOT: { id: exceptId } }) }, select: { docNo: true } });
  if (other) throw new BusinessError("DUPLICATE_TAX_INVOICE", `이 승인번호는 이미 ${other.docNo} 전표에 등록되어 있습니다. 승인번호를 다시 확인하세요.`, "taxInvoiceNo");
}

async function nextDocNo(tx: Tx, kind: DocKind, docDate: string): Promise<string> {
  const yymm = docDate.slice(2, 4) + docDate.slice(5, 7);
  const [row] = await tx.$queryRaw<{ lastSeq: number }[]>`
    INSERT INTO "DocCounter" (kind, yymm, "lastSeq") VALUES (${kind}::"DocKind", ${yymm}, 1)
    ON CONFLICT (kind, yymm) DO UPDATE SET "lastSeq" = "DocCounter"."lastSeq" + 1
    RETURNING "lastSeq"`;
  if (!row) throw new Error("채번 실패");
  return formatDocNo(kind, docDate, row.lastSeq);
}

/** 결제와 전표 수정이 같은 전표를 동시에 다루지 못하게 잠근다. 여러 건은 항상 id 순으로 잠가 교착을 막는다 */
export async function lockDocuments(tx: Tx, ids: string[]) {
  await tx.$queryRaw`SELECT id FROM "Document" WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
}

export async function paidOf(tx: Tx, documentId: string): Promise<bigint> {
  const { _sum } = await tx.paymentAllocation.aggregate({
    where: { documentId, payment: { canceledAt: null } }, _sum: { amount: true },
  });
  return _sum.amount ?? 0n;
}

// 동시 등록이 몰려도 순서를 기다리도록 여유를 둔다.
const TX = { maxWait: 15_000, timeout: 15_000 };

function computeAmounts(kind: DocKind, input: Pick<DocumentInput, "lines" | "taxType" | "vatOverride">, rounding: VatRounding) {
  const totals = calcTotals(input.lines, input.taxType, rounding);
  const vat = input.vatOverride ?? totals.vat;
  if (!isVatOverrideAllowed(kind, input.taxType, totals.vat, vat))
    throw new BusinessError("VAT_OVERRIDE", `부가세는 계산값 ${formatWon(totals.vat)}원을 사용합니다. 매입 과세 전표만 ±10원까지 고칠 수 있습니다.`, "vatOverride");
  if (totals.supply + vat > MAX_AMOUNT)
    throw new BusinessError("TOO_LARGE", "합계 금액이 너무 큽니다. 수량과 단가를 확인하세요.", "lines");
  return { supplyAmount: totals.supply, vatAmount: vat, totalAmount: totals.supply + vat };
}
const lineRows = (lines: DocumentInput["lines"]) => lines.map((l, i) => ({ ...l, seq: i + 1, supplyAmount: lineSupply(l) }));

export async function createDocument(db: Db, input: DocumentInput, ctx: Context) {
  return db.$transaction((tx) => createDocumentTx(tx, input, ctx), TX);
}

/** 이미 열린 트랜잭션 안에서 전표를 만든다(엑셀 일괄 등록이 함께 쓴다) */
export async function createDocumentTx(tx: Tx, input: DocumentInput, ctx: Context) {
  const t = TERMS[input.kind];
  {
    if (input.idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.idempotencyKey}, 0))`;
      const existing = await tx.document.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { lines: true } });
      if (existing?.createdBy === ctx.actorId) return existing;
      if (existing) throw new BusinessError("DUPLICATE", "이미 처리된 요청입니다. 화면을 새로 고친 뒤 다시 등록하세요.");
    }
    const partner = await tx.partner.findUnique({ where: { id: input.partnerId } });
    if (!partner?.isActive)
      throw new BusinessError("PARTNER_INACTIVE", "사용할 수 없는 거래처입니다. 사용 중인 거래처를 선택하세요.", "partnerId");
    if (!(input.kind === "SALES" ? partner.isSales : partner.isPurchase))
      throw new BusinessError("PARTNER_TYPE", `${partner.name}은(는) ${t.party}가 아닙니다. 거래처 관리에서 유형을 확인하세요.`, "partnerId");
    if (input.docDate > ctx.today)
      throw new BusinessError("FUTURE_DATE", "전표일은 오늘 이후로 정할 수 없습니다. 오늘이나 이전 날짜를 입력하세요.", "docDate");

    await assertTaxInvoiceFree(tx, input.kind, input.taxInvoiceNo);
    const company = await tx.company.findFirstOrThrow();
    const amounts = computeAmounts(input.kind, input, company.vatRounding);

    const document = await tx.document.create({
      data: {
        kind: input.kind, docNo: await nextDocNo(tx, input.kind, input.docDate),
        companyId: company.id, partnerId: partner.id,
        docDate: toDbDate(input.docDate), dueDate: toDbDate(input.dueDate),
        taxType: input.taxType, vatRounding: company.vatRounding,
        ...amounts, memo: input.memo, taxInvoiceNo: input.taxInvoiceNo, createdBy: ctx.actorId, idempotencyKey: input.idempotencyKey ?? null,
        lines: { create: lineRows(input.lines) },
      },
      include: { lines: true },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Document", entityId: document.id, after: document });
    return document;
  }
}

async function lockForEdit(tx: Tx, id: string, version: number) {
  await lockDocuments(tx, [id]);
  const doc = await tx.document.findFirst({ where: { id, deletedAt: null }, include: { lines: { orderBy: { seq: "asc" } } } });
  if (!doc) throw new BusinessError("NOT_FOUND", "전표를 찾을 수 없습니다. 이미 삭제되었을 수 있으니 목록을 새로 고치세요.");
  if (doc.version !== version)
    throw new BusinessError("CONFLICT", "그사이 다른 사람이 이 전표를 수정했습니다. 화면을 새로 고친 뒤 다시 수정하세요.");
  return doc;
}

export async function updateDocument(db: Db, input: UpdateDocumentInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    const before = await lockForEdit(tx, input.id, input.version);
    const t = TERMS[before.kind];
    const payments = await tx.payment.findMany({ where: { allocations: { some: { documentId: input.id } } }, orderBy: { payDate: "asc" } });
    if (input.partnerId !== before.partnerId) {
      if (payments.length)
        throw new BusinessError("PARTNER_LOCKED", `${t.pay} 이력이 있어 ${t.party}를 바꿀 수 없습니다. 기존 ${t.pay}을 취소하고 이 전표를 삭제한 뒤 새로 등록하세요.`, "partnerId");
      const partner = await tx.partner.findUnique({ where: { id: input.partnerId } });
      if (!partner?.isActive || !(before.kind === "SALES" ? partner.isSales : partner.isPurchase))
        throw new BusinessError("PARTNER_TYPE", `사용할 수 없는 ${t.party}입니다. 다른 ${t.party}를 선택하세요.`, "partnerId");
    }
    if (input.docDate > ctx.today)
      throw new BusinessError("FUTURE_DATE", "전표일은 오늘 이후로 정할 수 없습니다. 오늘이나 이전 날짜를 입력하세요.", "docDate");
    const firstPay = payments.find((p) => !p.canceledAt);
    if (firstPay && input.docDate > fromDbDate(firstPay.payDate))
      throw new BusinessError("AFTER_PAYMENT", `전표일은 첫 ${t.pay}일 ${fromDbDate(firstPay.payDate)}보다 늦을 수 없습니다. 더 이른 날짜를 입력하세요.`, "docDate");

    await assertTaxInvoiceFree(tx, before.kind, input.taxInvoiceNo, input.id);
    const amounts = computeAmounts(before.kind, input, before.vatRounding);
    const paid = await paidOf(tx, input.id);
    if (amounts.totalAmount < paid)
      throw new BusinessError("BELOW_PAID", `합계 ${formatWon(amounts.totalAmount)}원이 이미 등록된 ${t.pay}액 ${formatWon(paid)}원보다 작습니다. 합계를 늘리거나 ${t.pay}을 먼저 취소하세요.`, "lines");

    await tx.documentLine.deleteMany({ where: { documentId: input.id } });
    const after = await tx.document.update({
      where: { id: input.id },
      data: {
        partnerId: input.partnerId, docDate: toDbDate(input.docDate), dueDate: toDbDate(input.dueDate), taxType: input.taxType,
        memo: input.memo, taxInvoiceNo: input.taxInvoiceNo, ...amounts, version: { increment: 1 }, lines: { create: lineRows(input.lines) },
      },
      include: { lines: { orderBy: { seq: "asc" } } },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Document", entityId: input.id, before, after });
    return after;
  }, TX);
}

export async function deleteDocument(db: Db, input: DeleteDocumentInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    const before = await lockForEdit(tx, input.id, input.version);
    if (await paidOf(tx, input.id)) {
      const t = TERMS[before.kind];
      throw new BusinessError("HAS_PAYMENT", `${t.pay} 내역이 있어 삭제할 수 없습니다. ${t.pay}을 먼저 취소하세요.`);
    }
    const after = await tx.document.update({ where: { id: input.id }, data: { deletedAt: new Date(), version: { increment: 1 } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "Document", entityId: input.id, before, after });
    return after;
  }, TX);
}

export async function updatePaymentMemo(db: Db, input: PaymentMemoInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    const before = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!before || before.canceledAt) throw new BusinessError("NOT_FOUND", "수정할 수 있는 결제가 아닙니다. 화면을 새로 고치세요.");
    const { count } = await tx.payment.updateMany({ where: { id: input.paymentId, canceledAt: null }, data: { memo: input.memo } });
    if (!count) throw new BusinessError("NOT_FOUND", "그사이 취소된 결제입니다. 화면을 새로 고치세요.");
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Payment", entityId: input.paymentId, before, after: { ...before, memo: input.memo } });
  }, TX);
}

export async function registerPayment(db: Db, input: PaymentInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    await lockDocuments(tx, [input.documentId]);
    const doc = await tx.document.findFirst({ where: { id: input.documentId, deletedAt: null } });
    if (!doc) throw new BusinessError("NOT_FOUND", "전표를 찾을 수 없습니다. 목록을 새로 고친 뒤 다시 시도하세요.");
    const t = TERMS[doc.kind];

    const duplicate = await tx.payment.findUnique({
      where: { idempotencyKey: input.idempotencyKey }, include: { allocations: true },
    });
    if (duplicate) {
      const same = duplicate.createdBy === ctx.actorId && duplicate.amount === input.amount && duplicate.canceledAt === null
        && fromDbDate(duplicate.payDate) === input.payDate && duplicate.method === input.method
        && duplicate.allocations.some((a) => a.documentId === doc.id);
      if (same) return duplicate;
      throw new BusinessError("DUPLICATE", "이미 처리된 요청입니다. 화면을 새로 고친 뒤 다시 등록하세요.");
    }

    const balance = doc.totalAmount - (await paidOf(tx, doc.id));
    const problem = checkPayment({ amount: input.amount, balance, payDate: input.payDate, docDate: fromDbDate(doc.docDate), today: ctx.today });
    if (problem) {
      const [message, field] = {
        TOO_SMALL: [`${t.pay}액을 1원 이상 입력하세요.`, "amount"],
        OVER_BALANCE: [`${t.pay}액이 잔액 ${formatWon(balance)}원보다 큽니다. 잔액 이하로 입력하세요.`, "amount"],
        FUTURE: [`${t.pay}일은 오늘 이후로 정할 수 없습니다. 오늘이나 이전 날짜를 입력하세요.`, "payDate"],
        BEFORE_DOCUMENT: [`${t.pay}일이 전표일 ${fromDbDate(doc.docDate)}보다 빠릅니다. 전표일 이후 날짜를 입력하세요.`, "payDate"],
      }[problem] as [string, string];
      throw new BusinessError(problem, message, field);
    }

    const payment = await tx.payment.create({
      data: {
        kind: doc.kind === "SALES" ? "RECEIPT" : "DISBURSEMENT", partnerId: doc.partnerId,
        payDate: toDbDate(input.payDate), amount: input.amount, method: input.method, memo: input.memo,
        idempotencyKey: input.idempotencyKey, createdBy: ctx.actorId,
        allocations: { create: { documentId: doc.id, amount: input.amount } },
      },
      include: { allocations: true },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Payment", entityId: payment.id, after: payment });
    return payment;
  }, TX);
}

/** 거래처 한 곳의 수금·지급 한 건을 여러 전표에 나눠 등록한다. 0원 줄은 무시한다 */
export async function registerPartnerPayment(db: Db, input: PartnerPaymentInput, ctx: Context) {
  return db.$transaction((tx) => registerPartnerPaymentTx(tx, input, ctx), TX);
}

/** 이미 열린 트랜잭션 안에서 거래처 단위 결제를 등록한다(엑셀 일괄 등록이 함께 쓴다) */
export async function registerPartnerPaymentTx(tx: Tx, input: PartnerPaymentInput, ctx: Context) {
  const t = TERMS[input.kind];
  const items = input.allocations.filter((a) => a.amount > 0n);
  const amount = items.reduce((s, a) => s + a.amount, 0n);
  if (!items.length) throw new BusinessError("TOO_SMALL", `${t.pay}액을 1원 이상 입력하세요.`, "amount");
  if (amount > MAX_AMOUNT) throw new BusinessError("TOO_LARGE", "금액이 너무 큽니다. 나눠서 등록하세요.", "amount");
  if (input.payDate > ctx.today) throw new BusinessError("FUTURE", `${t.pay}일은 오늘 이후로 정할 수 없습니다. 오늘이나 이전 날짜를 입력하세요.`, "payDate");
  {
    const ids = items.map((a) => a.documentId);
    await lockDocuments(tx, ids);

    const duplicate = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey }, include: { allocations: true } });
    if (duplicate) {
      const same = duplicate.createdBy === ctx.actorId && duplicate.amount === amount && duplicate.canceledAt === null
        && duplicate.partnerId === input.partnerId && fromDbDate(duplicate.payDate) === input.payDate && duplicate.method === input.method;
      if (same) return duplicate;
      throw new BusinessError("DUPLICATE", "이미 처리된 요청입니다. 화면을 새로 고친 뒤 다시 등록하세요.");
    }

    const docs = await tx.document.findMany({ where: { id: { in: ids }, deletedAt: null } });
    if (docs.length !== ids.length) throw new BusinessError("NOT_FOUND", "그사이 삭제된 전표가 있습니다. 화면을 새로 고친 뒤 다시 등록하세요.");
    const byId = new Map(docs.map((d) => [d.id, d]));
    for (const a of items) {
      const doc = byId.get(a.documentId)!;
      if (doc.partnerId !== input.partnerId || doc.kind !== input.kind)
        throw new BusinessError("MISMATCH", `${doc.docNo} 은(는) 이 ${t.party}의 ${t.doc} 전표가 아닙니다. 화면을 새로 고치세요.`);
      const balance = doc.totalAmount - (await paidOf(tx, doc.id));
      const problem = checkPayment({ amount: a.amount, balance, payDate: input.payDate, docDate: fromDbDate(doc.docDate), today: ctx.today });
      if (problem === "OVER_BALANCE")
        throw new BusinessError(problem, `${doc.docNo} 에 넣은 금액이 잔액 ${formatWon(balance)}원보다 큽니다. 잔액 이하로 고치세요.`, "allocations");
      if (problem === "BEFORE_DOCUMENT")
        throw new BusinessError(problem, `${t.pay}일이 ${doc.docNo} 의 전표일 ${fromDbDate(doc.docDate)}보다 빠릅니다. ${t.pay}일을 늦추거나 이 전표의 금액을 0으로 하세요.`, "payDate");
    }

    const payment = await tx.payment.create({
      data: {
        kind: input.kind === "SALES" ? "RECEIPT" : "DISBURSEMENT", partnerId: input.partnerId,
        payDate: toDbDate(input.payDate), amount, method: input.method, memo: input.memo,
        idempotencyKey: input.idempotencyKey, createdBy: ctx.actorId,
        allocations: { createMany: { data: items.map((a) => ({ documentId: a.documentId, amount: a.amount })) } },
      },
      include: { allocations: true },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Payment", entityId: payment.id, after: payment });
    return payment;
  }
}

/**
 * 등록한 수금·지급을 고친다. 결제 행은 DB 가 바꾸지 못하게 막으므로 기존 결제를 취소(사유 기록)하고 새 결제를 만든다.
 * 메모만 바뀌면 취소하지 않고 메모만 고친다. 전표는 기존 결제가 나눠 넣은 전표 안에서만 고를 수 있다.
 */
export async function replacePayment(db: Db, input: ReplacePaymentInput, ctx: Context) {
  const items = input.allocations.filter((a) => a.amount > 0n);
  const amount = items.reduce((s, a) => s + a.amount, 0n);
  return db.$transaction(async (tx) => {
    const old = await tx.payment.findUnique({ where: { id: input.paymentId }, include: { allocations: true } });
    if (!old) throw new BusinessError("NOT_FOUND", "결제 내역을 찾을 수 없습니다. 화면을 새로 고치세요.");
    const kind: DocKind = old.kind === "RECEIPT" ? "SALES" : "PURCHASE";
    const t = TERMS[kind];
    const ids = old.allocations.map((a) => a.documentId);
    await lockDocuments(tx, ids);

    const duplicate = await tx.payment.findUnique({ where: { idempotencyKey: input.idempotencyKey } });
    if (duplicate) {
      if (duplicate.createdBy === ctx.actorId && old.canceledAt) return duplicate;
      throw new BusinessError("DUPLICATE", "이미 처리된 요청입니다. 화면을 새로 고친 뒤 다시 수정하세요.");
    }
    if (old.canceledAt) throw new BusinessError("ALREADY_CANCELED", `이미 취소된 ${t.pay}이라 고칠 수 없습니다. 화면을 새로 고치세요.`);
    if (!items.length) throw new BusinessError("TOO_SMALL", `${t.pay}액을 1원 이상 입력하세요. 없애려면 ${t.pay} 취소를 쓰세요.`, "amount");
    if (amount > MAX_AMOUNT) throw new BusinessError("TOO_LARGE", "금액이 너무 큽니다. 나눠서 등록하세요.", "amount");
    if (items.some((a) => !ids.includes(a.documentId)))
      throw new BusinessError("MISMATCH", `원래 ${t.pay}에 없던 전표는 넣을 수 없습니다. 새 전표에는 ${t.pay}을 따로 등록하세요.`);
    if (input.payDate > ctx.today) throw new BusinessError("FUTURE", `${t.pay}일은 오늘 이후로 정할 수 없습니다. 오늘이나 이전 날짜를 입력하세요.`, "payDate");

    const oldAmount = new Map(old.allocations.map((a) => [a.documentId, a.amount]));
    const same = fromDbDate(old.payDate) === input.payDate && old.method === input.method
      && items.length === old.allocations.length && items.every((a) => oldAmount.get(a.documentId) === a.amount);
    if (same) {
      if (old.memo === input.memo) throw new BusinessError("NO_CHANGE", "바뀐 내용이 없습니다. 고칠 값을 입력하세요.");
      const after = await tx.payment.update({ where: { id: old.id }, data: { memo: input.memo } });
      await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Payment", entityId: old.id, before: old, after });
      return after;
    }

    const canceled = await tx.payment.update({
      where: { id: old.id },
      data: { canceledAt: new Date(), canceledBy: ctx.actorId, cancelReason: `수정: ${input.reason}` },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CANCEL", entity: "Payment", entityId: old.id, before: old, after: canceled });

    const docs = new Map((await tx.document.findMany({ where: { id: { in: ids } } })).map((d) => [d.id, d]));
    for (const a of items) {
      const doc = docs.get(a.documentId)!;
      if (doc.deletedAt) throw new BusinessError("NOT_FOUND", `${doc.docNo} 은(는) 삭제된 전표라 넣을 수 없습니다. 이 전표의 금액을 0으로 하세요.`);
      const balance = doc.totalAmount - (await paidOf(tx, doc.id));
      const problem = checkPayment({ amount: a.amount, balance, payDate: input.payDate, docDate: fromDbDate(doc.docDate), today: ctx.today });
      if (problem === "OVER_BALANCE")
        throw new BusinessError(problem, `${doc.docNo} 에 넣은 금액이 넣을 수 있는 금액 ${formatWon(balance)}원보다 큽니다. 줄여서 다시 저장하세요.`, "allocations");
      if (problem === "BEFORE_DOCUMENT")
        throw new BusinessError(problem, `${t.pay}일이 ${doc.docNo} 의 전표일 ${fromDbDate(doc.docDate)}보다 빠릅니다. 그 이후 날짜를 입력하세요.`, "payDate");
    }
    const payment = await tx.payment.create({
      data: {
        kind: old.kind, partnerId: old.partnerId, payDate: toDbDate(input.payDate), amount, method: input.method, memo: input.memo,
        idempotencyKey: input.idempotencyKey, createdBy: ctx.actorId,
        allocations: { createMany: { data: items.map((a) => ({ documentId: a.documentId, amount: a.amount })) } },
      },
      include: { allocations: true },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Payment", entityId: payment.id, after: { ...payment, replaces: old.id } });
    return payment;
  }, TX);
}

export async function cancelPayment(db: Db, input: CancelPaymentInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    const allocations = await tx.paymentAllocation.findMany({ where: { paymentId: input.paymentId } });
    await lockDocuments(tx, allocations.map((a) => a.documentId));
    const before = await tx.payment.findUnique({ where: { id: input.paymentId } });
    if (!before) throw new BusinessError("NOT_FOUND", "결제 내역을 찾을 수 없습니다. 화면을 새로 고치세요.");
    if (before.canceledAt) throw new BusinessError("ALREADY_CANCELED", "이미 취소된 결제입니다. 화면을 새로 고치세요.");
    const after = await tx.payment.update({
      where: { id: before.id },
      data: { canceledAt: new Date(), canceledBy: ctx.actorId, cancelReason: input.reason },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CANCEL", entity: "Payment", entityId: before.id, before, after });
    return after;
  }, TX);
}

export async function getDocumentBalance(db: Db | Tx, documentId: string, today: string) {
  const doc = await db.document.findFirst({
    where: { id: documentId, deletedAt: null },
    include: { allocations: { where: { payment: { canceledAt: null } } } },
  });
  if (!doc) return null;
  const paid = doc.allocations.reduce((sum, a) => sum + a.amount, 0n);
  return {
    docNo: doc.docNo, total: doc.totalAmount, paid, balance: doc.totalAmount - paid,
    payCount: doc.allocations.length, status: documentStatus(doc.totalAmount, paid, fromDbDate(doc.dueDate), today),
  };
}
