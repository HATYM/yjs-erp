"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { cancelPaymentSchema, deleteDocumentSchema, documentSchema, importSchema, partnerPaymentSchema, paymentMemoSchema, paymentSchema, replacePaymentSchema, updateDocumentSchema } from "../schema";
import { commitImport, previewImport } from "./import";
import { cancelPayment, createDocument, deleteDocument, registerPartnerPayment, registerPayment, replacePayment, updateDocument, updatePaymentMemo } from "./services";

const create = authorizedAction((i) => `document.create.${i.kind}` as const, documentSchema, async (i, ctx) => {
  const d = await createDocument(getDb(), i, ctx);
  return { id: d.id, docNo: d.docNo };
});
const update = authorizedAction("document.update", updateDocumentSchema, async (i, ctx) => {
  const d = await updateDocument(getDb(), i, ctx);
  return { id: d.id, docNo: d.docNo };
});
const remove = authorizedAction("document.delete", deleteDocumentSchema, async (i, ctx) => { await deleteDocument(getDb(), i, ctx); return null; });
const pay = authorizedAction("payment.write", paymentSchema, async (i, ctx) => { await registerPayment(getDb(), i, ctx); return null; });
const payPartner = authorizedAction("payment.write", partnerPaymentSchema, async (i, ctx) => {
  const p = await registerPartnerPayment(getDb(), i, ctx);
  return { id: p.id, amount: p.amount.toString(), count: p.allocations.length };
});
const replace = authorizedAction("payment.write", replacePaymentSchema, async (i, ctx) => { const p = await replacePayment(getDb(), i, ctx); return { id: p.id }; });
const importRun = authorizedAction((i) => (i.type === "documents" ? `document.create.${i.kind}` as const : "payment.write"), importSchema,
  async (i, ctx) => (i.commit ? { saved: await commitImport(getDb(), i, ctx) } : { preview: await previewImport(getDb(), i, ctx) }));
const cancel = authorizedAction("payment.write", cancelPaymentSchema, async (i, ctx) => { await cancelPayment(getDb(), i, ctx); return null; });
const memo = authorizedAction("payment.write", paymentMemoSchema, async (i, ctx) => { await updatePaymentMemo(getDb(), i, ctx); return null; });

export async function createDocumentAction(raw: unknown) { return create(raw); }
export async function updateDocumentAction(raw: unknown) { return update(raw); }
export async function deleteDocumentAction(raw: unknown) { return remove(raw); }
export async function registerPaymentAction(raw: unknown) { return pay(raw); }
export async function registerPartnerPaymentAction(raw: unknown) { return payPartner(raw); }
export async function replacePaymentAction(raw: unknown) { return replace(raw); }
export async function importExcelAction(raw: unknown) { return importRun(raw); }
export async function cancelPaymentAction(raw: unknown) { return cancel(raw); }
export async function updatePaymentMemoAction(raw: unknown) { return memo(raw); }
