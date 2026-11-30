import type { Tx } from "@/lib/db";
import type { Prisma } from "@/generated/prisma/client";

/** bigint·Date 를 문자열로 바꿔 JSON 으로 남긴다 */
const toJson = (value: unknown): Prisma.InputJsonValue =>
  JSON.parse(JSON.stringify(value, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));

/** 변경과 같은 트랜잭션에서 호출할 것 */
export async function recordAudit(tx: Tx, a: {
  actorId: string; action: string; entity: string; entityId: string; before?: unknown; after?: unknown;
}) {
  await tx.auditLog.create({
    data: {
      actorId: a.actorId, action: a.action, entity: a.entity, entityId: a.entityId,
      ...(a.before === undefined ? {} : { before: toJson(a.before) }),
      ...(a.after === undefined ? {} : { after: toJson(a.after) }),
    },
  });
}
