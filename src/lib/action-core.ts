import { z } from "zod";
import { todayKst } from "./clock";
import { BusinessError } from "./errors";
import { can, type Permission, type Role } from "./permissions";

export type ActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; code: string; message: string; fields?: Record<string, string> };

export type ActionUser = { id: string; role: Role; mustChangePassword: boolean; sessionId: string };
export type ActionContext = { user: ActionUser; actorId: string; today: string };

/** 세션 → 권한 → 입력 검증 → 실행. 프레임워크와 분리해 통합 테스트에서 직접 검사한다 */
export async function runAction<S extends z.ZodType, T>(
  getUser: () => Promise<ActionUser | null>,
  permission: Permission | ((input: z.output<S>) => Permission),
  schema: S,
  handler: (input: z.output<S>, ctx: ActionContext) => Promise<T>,
  raw: unknown,
): Promise<ActionResult<T>> {
  const user = await getUser();
  if (!user) return { ok: false, code: "UNAUTHENTICATED", message: "로그인이 만료되었습니다. 다시 로그인하세요." };
  const deny = { ok: false, code: "FORBIDDEN", message: "이 작업을 할 권한이 없습니다. 관리자에게 권한을 요청하세요." } as const;
  if (typeof permission !== "function" && !can(user.role, permission)) return deny;
  if (user.mustChangePassword && permission !== "account.self")
    return { ok: false, code: "PASSWORD_CHANGE_REQUIRED", message: "비밀번호를 먼저 변경하세요." };

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    // 입력에 따라 권한이 달라지는 작업은 조회 전용 역할에게 검증 결과를 알려 주지 않는다.
    if (user.role === "VIEWER" && typeof permission === "function") return deny;
    const fields: Record<string, string> = {};
    for (const issue of parsed.error.issues) fields[issue.path.join(".")] ??= issue.message;
    return { ok: false, code: "INVALID", message: "입력한 내용을 확인하세요.", fields };
  }
  if (typeof permission === "function" && !can(user.role, permission(parsed.data))) return deny;

  try {
    return { ok: true, data: await handler(parsed.data, { user, actorId: user.id, today: todayKst() }) };
  } catch (error) {
    if (error instanceof BusinessError)
      return { ok: false, code: error.code, message: error.message, ...(error.field ? { fields: { [error.field]: error.message } } : {}) };
    console.error("[action]", error);
    return { ok: false, code: "INTERNAL", message: "저장하지 못했습니다. 잠시 후 다시 시도하고, 계속되면 관리자에게 알려 주세요." };
  }
}
