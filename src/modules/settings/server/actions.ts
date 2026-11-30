"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { changePasswordSchema } from "../schema";
import { changePassword } from "./services";

const run = authorizedAction("account.self", changePasswordSchema, async (input, ctx) => {
  await changePassword(getDb(), input, { actorId: ctx.actorId, sessionId: ctx.user.sessionId });
  return null;
});
export async function changePasswordAction(raw: unknown) {
  return run(raw);
}
