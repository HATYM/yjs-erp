import { hashPassword, verifyPassword } from "better-auth/crypto";
import type { Db } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import type { ChangePasswordInput } from "../schema";

/** 비밀번호를 바꾸고 다른 기기의 로그인을 모두 끊는다 */
export async function changePassword(db: Db, input: ChangePasswordInput, ctx: { actorId: string; sessionId: string }) {
  const account = await db.account.findFirst({ where: { userId: ctx.actorId, providerId: "credential" } });
  if (!account?.password || !(await verifyPassword({ hash: account.password, password: input.current })))
    throw new BusinessError("WRONG_PASSWORD", "현재 비밀번호가 맞지 않습니다. 다시 입력하세요.", "current");
  const password = await hashPassword(input.next);
  await db.$transaction(async (tx) => {
    // 그사이 다른 곳에서 비밀번호가 바뀌었으면 덮어쓰지 않는다.
    const { count } = await tx.account.updateMany({ where: { id: account.id, password: account.password }, data: { password } });
    if (count !== 1) throw new BusinessError("CONFLICT", "비밀번호가 이미 바뀌었습니다. 다시 로그인하세요.");
    await tx.user.update({ where: { id: ctx.actorId }, data: { mustChangePassword: false } });
    await tx.session.deleteMany({ where: { userId: ctx.actorId, id: { not: ctx.sessionId } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CHANGE_PASSWORD", entity: "User", entityId: ctx.actorId });
  });
}
