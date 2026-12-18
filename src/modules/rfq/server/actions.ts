"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { createRfqSchema, rfqIdSchema, sendRfqSchema, updateRfqSchema } from "../schema";
import { createRfq, deleteRfq, sendRfq, updateRfq } from "./services";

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
