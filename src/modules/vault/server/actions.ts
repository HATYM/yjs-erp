"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { createCredentialSchema, credentialIdSchema, updateCredentialSchema } from "../schema";
import { createCredential, deleteCredential, revealCredential, updateCredential } from "./services";

const create = authorizedAction("vault.manage", createCredentialSchema, async (i, ctx) => { await createCredential(getDb(), i, ctx); return null; });
const update = authorizedAction("vault.manage", updateCredentialSchema, async (i, ctx) => { await updateCredential(getDb(), i, ctx); return null; });
const remove = authorizedAction("vault.manage", credentialIdSchema, async (i, ctx) => { await deleteCredential(getDb(), i.id, ctx); return null; });
const reveal = authorizedAction("vault.manage", credentialIdSchema, (i, ctx) => revealCredential(getDb(), i.id, ctx));

export async function createCredentialAction(raw: unknown) { return create(raw); }
export async function updateCredentialAction(raw: unknown) { return update(raw); }
export async function deleteCredentialAction(raw: unknown) { return remove(raw); }
export async function revealCredentialAction(raw: unknown) { return reveal(raw); }
