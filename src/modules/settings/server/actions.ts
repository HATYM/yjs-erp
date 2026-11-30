"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { changePasswordSchema, companySchema, createUserSchema, resetPasswordSchema, updateUserSchema } from "../schema";
import { addUser, resetPassword, updateCompany, updateUser } from "./admin";
import { changePassword } from "./services";

const run = authorizedAction("account.self", changePasswordSchema, async (input, ctx) => {
  await changePassword(getDb(), input, { actorId: ctx.actorId, sessionId: ctx.user.sessionId });
  return null;
});
export async function changePasswordAction(raw: unknown) {
  return run(raw);
}

const company = authorizedAction("settings.manage", companySchema, async (i, ctx) => { await updateCompany(getDb(), i, ctx); return null; });
const add = authorizedAction("settings.manage", createUserSchema, (i, ctx) => addUser(getDb(), i, ctx));
const update = authorizedAction("settings.manage", updateUserSchema, async (i, ctx) => { await updateUser(getDb(), i, ctx); return null; });
const reset = authorizedAction("settings.manage", resetPasswordSchema, (i, ctx) => resetPassword(getDb(), i.id, ctx));
export async function updateCompanyAction(raw: unknown) { return company(raw); }
export async function addUserAction(raw: unknown) { return add(raw); }
export async function updateUserAction(raw: unknown) { return update(raw); }
export async function resetPasswordAction(raw: unknown) { return reset(raw); }
