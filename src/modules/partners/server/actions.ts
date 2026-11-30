"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { createPartnerSchema, updatePartnerSchema } from "../schema";
import { createPartner, updatePartner } from "./services";

const create = authorizedAction("partner.write", createPartnerSchema, async (i, ctx) => { await createPartner(getDb(), i, ctx); return null; });
const update = authorizedAction("partner.write", updatePartnerSchema, async (i, ctx) => { await updatePartner(getDb(), i, ctx); return null; });
export async function createPartnerAction(raw: unknown) { return create(raw); }
export async function updatePartnerAction(raw: unknown) { return update(raw); }
