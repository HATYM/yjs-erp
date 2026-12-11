import { randomBytes } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { createUser } from "@/lib/auth/create-user";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import type { CompanyInput, CreateUserInput, UpdateUserInput } from "../schema";

type Context = { actorId: string };
const SAFE = { id: true, name: true, phone: true, email: true, role: true, isActive: true, mustChangePassword: true } as const; // 감사 로그에 비밀번호가 들어가지 않게 한다
const temporaryPassword = () => randomBytes(12).toString("base64url");

export async function updateCompany(db: Db, input: CompanyInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.company.findFirstOrThrow();
    const after = await tx.company.update({ where: { id: before.id }, data: { ...input, bizNo: input.bizNo || null } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Company", entityId: before.id, before, after });
  });
}

export const listUsers = (db: Db) =>
  db.user.findMany({ where: { accounts: { some: { providerId: "credential" } } }, select: SAFE, orderBy: [{ isActive: "desc" }, { name: "asc" }, { id: "asc" }] });
export type UserList = Awaited<ReturnType<typeof listUsers>>;

/** 관리자 변경을 한 줄로 세워, 두 관리자가 서로를 동시에 내려도 한 명은 남게 한다 */
const lockUsers = (tx: Tx) => tx.$executeRaw`SELECT pg_advisory_xact_lock(718293)`;

/** 임시 비밀번호는 이 반환값으로 한 번만 보여 준다 */
export async function addUser(db: Db, input: CreateUserInput, ctx: Context) {
  const password = temporaryPassword();
  await db.$transaction(async (tx) => {
    await lockUsers(tx);
    if (await tx.user.findUnique({ where: { email: input.email } }))
      throw new BusinessError("DUPLICATE_EMAIL", "이미 등록된 이메일입니다. 다른 이메일을 쓰거나 기존 사용자를 수정하세요.", "email");
    const { id } = await createUser(tx, { ...input, password });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "User", entityId: id, after: await tx.user.findUnique({ where: { id }, select: SAFE }) });
  });
  return { email: input.email, password };
}

export async function updateUser(db: Db, { id, ...data }: UpdateUserInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    await lockUsers(tx);
    const before = await tx.user.findUnique({ where: { id }, select: SAFE });
    if (!before) throw new BusinessError("NOT_FOUND", "사용자를 찾을 수 없습니다. 목록을 새로 고치세요.");
    if (id === ctx.actorId && (data.role !== before.role || !data.isActive))
      throw new BusinessError("SELF", "자신의 권한을 바꾸거나 사용을 중지할 수 없습니다. 다른 관리자에게 요청하세요.");
    const after = await tx.user.update({ where: { id }, data, select: SAFE });
    if (!(await tx.user.count({ where: { role: "ADMIN", isActive: true, accounts: { some: { providerId: "credential" } } } })))
      throw new BusinessError("LAST_ADMIN", "관리자가 한 명도 남지 않습니다. 다른 사용자를 관리자로 지정한 뒤 바꾸세요.");
    if (!data.isActive) await tx.session.deleteMany({ where: { userId: id } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "User", entityId: id, before, after });
  });
}

export async function resetPassword(db: Db, id: string, ctx: Context) {
  if (id === ctx.actorId) throw new BusinessError("SELF", "자신의 비밀번호는 왼쪽 메뉴의 비밀번호 변경에서 바꾸세요.");
  const password = temporaryPassword();
  const hash = await hashPassword(password);
  const email = await db.$transaction(async (tx) => {
    await lockUsers(tx);
    const { count } = await tx.account.updateMany({ where: { userId: id, providerId: "credential" }, data: { password: hash } });
    if (!count) throw new BusinessError("NOT_FOUND", "사용자를 찾을 수 없습니다. 목록을 새로 고치세요.");
    const user = await tx.user.update({ where: { id }, data: { mustChangePassword: true }, select: SAFE });
    await tx.session.deleteMany({ where: { userId: id } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "RESET_PASSWORD", entity: "User", entityId: id });
    return user.email;
  });
  return { email, password };
}
