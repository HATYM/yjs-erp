import "server-only";
import type { z } from "zod";
import { runAction, type ActionContext, type ActionResult } from "./action-core";
import { getCurrentUser } from "./auth/session";
import type { Permission } from "./permissions";

/** 모든 변경(Server Action)은 이 래퍼를 거친다 */
export function authorizedAction<S extends z.ZodType, T>(
  permission: Permission | ((input: z.output<S>) => Permission),
  schema: S,
  handler: (input: z.output<S>, ctx: ActionContext) => Promise<T>,
) {
  return (raw: unknown): Promise<ActionResult<T>> => runAction(getCurrentUser, permission, schema, handler, raw);
}
