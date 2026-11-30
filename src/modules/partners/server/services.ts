import { Prisma } from "@/generated/prisma/client";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import type { PartnerInput, UpdatePartnerInput } from "../schema";

type Context = { actorId: string };

async function assertUnique(tx: Tx, bizNo: string, selfId?: string) {
  const same = await tx.partner.findUnique({ where: { bizNo } });
  if (same && same.id !== selfId)
    throw new BusinessError("DUPLICATE_BIZNO", `이미 "${same.name}"에 등록된 사업자번호입니다. 번호를 확인하거나 기존 거래처를 수정하세요.`, "bizNo");
}

/** 검사와 저장 사이에 같은 번호가 등록된 경우 */
async function guardRace<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002")
      throw new BusinessError("DUPLICATE_BIZNO", "방금 같은 사업자번호가 등록되었습니다. 목록을 새로 고쳐 확인하세요.", "bizNo");
    throw e;
  }
}

export const createPartner = (db: Db, input: PartnerInput, ctx: Context) =>
  guardRace(() => db.$transaction(async (tx) => {
    await assertUnique(tx, input.bizNo);
    const partner = await tx.partner.create({ data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Partner", entityId: partner.id, after: partner });
    return partner;
  }));

export const updatePartner = (db: Db, { id, version, ...data }: UpdatePartnerInput, ctx: Context) =>
  guardRace(() => db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Partner" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await tx.partner.findUnique({ where: { id } });
    if (!before) throw new BusinessError("NOT_FOUND", "거래처를 찾을 수 없습니다. 목록을 새로 고치세요.");
    if (before.version !== version) throw new BusinessError("CONFLICT", "그사이 다른 사람이 이 거래처를 수정했습니다. 화면을 새로 고친 뒤 다시 수정하세요.");
    await assertUnique(tx, data.bizNo, id);
    for (const [flag, kind, label] of [["isSales", "SALES", "매출처"], ["isPurchase", "PURCHASE", "매입처"]] as const)
      if (before[flag] && !data[flag] && (await tx.document.count({ where: { partnerId: id, kind, deletedAt: null } })))
        throw new BusinessError("TYPE_IN_USE", `등록된 전표가 있어 ${label}를 해제할 수 없습니다. 더 거래하지 않으면 "사용 중"을 해제하세요.`, "type");
    const after = await tx.partner.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Partner", entityId: id, before, after });
    return after;
  }));
