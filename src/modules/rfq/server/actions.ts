"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { addVendorsSchema, createRfqSchema, rfqIdSchema, sendRfqSchema, updateRfqSchema, updateVendorSchema, vendorIdSchema } from "../schema";
import { addVendors, createRfq, deleteRfq, deleteVendor, sendRfq, updateRfq, updateVendor } from "./services";

const create = authorizedAction("rfq.write", createRfqSchema, (i, ctx) => createRfq(getDb(), i, ctx));
const update = authorizedAction("rfq.write", updateRfqSchema, (i, ctx) => updateRfq(getDb(), i, ctx));
// 작성자 본인 또는 rfq.delete(관리자)만 지울 수 있다
const remove = authorizedAction("rfq.write", rfqIdSchema, async (i, ctx) => {
  await deleteRfq(getDb(), i.id, ctx, { anyone: can(ctx.user.role, "rfq.delete") });
  return null;
});
const send = authorizedAction("rfq.write", sendRfqSchema, (i, ctx) => sendRfq(getDb(), i, ctx));

export async function createRfqAction(raw: unknown) { return create(raw); }
export async function updateRfqAction(raw: unknown) { return update(raw); }
export async function deleteRfqAction(raw: unknown) { return remove(raw); }
export async function sendRfqAction(raw: unknown) { return send(raw); }

// 견적 업체 목록: 견적요청을 쓰는 사람이 관리한다
const addV = authorizedAction("rfq.write", addVendorsSchema, (i, ctx) => addVendors(getDb(), i.vendors, ctx));
const updateV = authorizedAction("rfq.write", updateVendorSchema, async (i, ctx) => { await updateVendor(getDb(), i, ctx); return null; });
const deleteV = authorizedAction("rfq.write", vendorIdSchema, async (i, ctx) => { await deleteVendor(getDb(), i.id, ctx); return null; });
export async function addVendorsAction(raw: unknown) { return addV(raw); }
export async function updateVendorAction(raw: unknown) { return updateV(raw); }
export async function deleteVendorAction(raw: unknown) { return deleteV(raw); }
