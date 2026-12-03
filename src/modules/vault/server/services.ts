import { randomUUID } from "node:crypto";
import { fromDbDate, toDbDate } from "@/lib/clock";
import type { Db } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import { decryptSecret, encryptSecret, parseKey } from "../lib/crypto";
import type { CreateCredentialInput, UpdateCredentialInput } from "../schema";

type Context = { actorId: string };

export const vaultKey = (raw = process.env.VAULT_KEY) => parseKey(raw);
function requireKey(raw?: string): Buffer {
  const key = vaultKey(raw);
  if (!key) throw new BusinessError("NO_KEY", "암호화 키(VAULT_KEY)가 설정되지 않아 저장할 수 없습니다. 관리자에게 알려 주세요.");
  return key;
}

/** 감사 로그에는 암호문도 남기지 않는다 */
const safe = (row: { passwordEnc: string } & Record<string, unknown>) => Object.fromEntries(Object.entries(row).filter(([k]) => k !== "passwordEnc"));

export async function createCredential(db: Db, input: CreateCredentialInput, ctx: Context, rawKey?: string) {
  const key = requireKey(rawKey);
  const id = randomUUID();
  const { password, recordDate, ...rest } = input;
  return db.$transaction(async (tx) => {
    const row = await tx.siteCredential.create({
      data: { ...rest, id, recordDate: toDbDate(recordDate), passwordEnc: encryptSecret(key, password, id), createdBy: ctx.actorId, updatedBy: ctx.actorId },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "SiteCredential", entityId: id, after: safe(row) });
    return row;
  });
}

export async function updateCredential(db: Db, { id, version, password, recordDate, ...rest }: UpdateCredentialInput, ctx: Context, rawKey?: string) {
  const key = requireKey(rawKey);
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "SiteCredential" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await tx.siteCredential.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new BusinessError("NOT_FOUND", "항목을 찾을 수 없습니다. 목록을 새로 고치세요.");
    if (before.version !== version) throw new BusinessError("CONFLICT", "그사이 다른 사람이 수정했습니다. 화면을 새로 고친 뒤 다시 수정하세요.");
    const after = await tx.siteCredential.update({
      where: { id },
      data: { ...rest, recordDate: toDbDate(recordDate), updatedBy: ctx.actorId, version: { increment: 1 }, ...(password ? { passwordEnc: encryptSecret(key, password, id) } : {}) },
    });
    await recordAudit(tx, {
      actorId: ctx.actorId, action: "UPDATE", entity: "SiteCredential", entityId: id,
      before: safe(before), after: { ...safe(after), ...(password ? { passwordChanged: true } : {}) },
    });
    return after;
  });
}

export async function deleteCredential(db: Db, id: string, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.siteCredential.findFirst({ where: { id, deletedAt: null } });
    if (!before) throw new BusinessError("NOT_FOUND", "항목을 찾을 수 없습니다. 목록을 새로 고치세요.");
    await tx.siteCredential.update({ where: { id }, data: { deletedAt: new Date(), updatedBy: ctx.actorId } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "SiteCredential", entityId: id, before: safe(before) });
  });
}

/** 비밀번호를 볼 때마다 감사 로그에 남긴다 */
export async function revealCredential(db: Db, id: string, ctx: Context, rawKey?: string): Promise<string> {
  const key = requireKey(rawKey);
  const row = await db.siteCredential.findFirst({ where: { id, deletedAt: null } });
  if (!row) throw new BusinessError("NOT_FOUND", "항목을 찾을 수 없습니다. 목록을 새로 고치세요.");
  let plain: string;
  try {
    plain = decryptSecret(key, row.passwordEnc, id);
  } catch {
    throw new BusinessError("DECRYPT", "비밀번호를 풀 수 없습니다. 암호화 키가 바뀌었을 수 있으니 관리자에게 알려 주세요.");
  }
  await db.$transaction((tx) => recordAudit(tx, { actorId: ctx.actorId, action: "REVEAL", entity: "SiteCredential", entityId: id }));
  return plain;
}

export async function listCredentials(db: Db, q: string) {
  const term = q.trim();
  const rows = await db.siteCredential.findMany({
    where: {
      deletedAt: null,
      ...(term && { OR: (["siteName", "url", "username", "note1", "note2"] as const).map((f) => ({ [f]: { contains: term, mode: "insensitive" as const } })) }),
    },
    orderBy: [{ siteName: "asc" }, { id: "asc" }],
    select: { id: true, siteName: true, url: true, username: true, recordDate: true, note1: true, note2: true, version: true, updatedAt: true },
  });
  return rows.map((r) => ({ ...r, recordDate: fromDbDate(r.recordDate), updatedAt: r.updatedAt.toISOString() }));
}
export type CredentialRow = Awaited<ReturnType<typeof listCredentials>>[number];
