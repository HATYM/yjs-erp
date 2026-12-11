import { randomUUID } from "node:crypto";
import { readSheet, SheetReadError } from "@/io/xlsx";
import { toDbDate } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import type { NoteInput, ProductInput, UpdateNoteInput } from "../schema";

// 권한은 검사하지 않는다. actions.ts 의 authorizedAction 을 통해서만 호출할 것.
type Context = { actorId: string };

function noteData(input: NoteInput) {
  const { noteDate, ...rest } = input;
  delete (rest as Partial<NoteInput>).lines;
  return { ...rest, noteDate: toDbDate(noteDate) };
}
const snapshot = (tx: Tx, id: string) => tx.deliveryNote.findUnique({ where: { id }, include: { lines: { orderBy: { seq: "asc" }, select: { pn: true, description: true, quantity: true } } } });

/** 처음 보는 P/N 은 품목 목록에 '자동 등록' 으로 넣는다(원본과 같음) */
async function autoRegister(tx: Tx, lines: NoteInput["lines"], ctx: Context) {
  for (const { pn, description } of lines) {
    if (!pn || !description) continue;
    const rows = await tx.$queryRaw<{ id: string }[]>`
      INSERT INTO "Product"(id, pn, description, source, "updatedAt") VALUES (${randomUUID()}::uuid, ${pn}, ${description}, '자동 등록', now())
      ON CONFLICT ((lower(btrim(pn)))) DO NOTHING RETURNING id::text`;
    if (rows[0]) await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Product", entityId: rows[0].id, after: { pn, description, source: "자동 등록" } });
  }
}

export async function createNote(db: Db, input: NoteInput, ctx: Context) {
  const id = randomUUID();
  return db.$transaction(async (tx) => {
    await tx.deliveryNote.create({
      data: { ...noteData(input), id, createdBy: ctx.actorId, updatedBy: ctx.actorId, lines: { create: input.lines.map((l, i) => ({ ...l, seq: i + 1 })) } },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "DeliveryNote", entityId: id, after: await snapshot(tx, id) });
    await autoRegister(tx, input.lines, ctx);
    return { id };
  });
}

export async function updateNote(db: Db, { id, version, ...input }: UpdateNoteInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "DeliveryNote" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await snapshot(tx, id);
    if (!before || before.deletedAt) throw new BusinessError("NOT_FOUND", "이미 삭제되었거나 없는 납품확인서입니다. 이력을 새로 고치세요.");
    if (before.version !== version) throw new BusinessError("CONFLICT", "그사이 다른 사람이 수정했습니다. 이력에서 다시 불러온 뒤 수정하세요.");
    await tx.deliveryNoteLine.deleteMany({ where: { noteId: id } });
    await tx.deliveryNote.update({
      where: { id },
      data: { ...noteData(input), version: { increment: 1 }, updatedBy: ctx.actorId, lines: { create: input.lines.map((l, i) => ({ ...l, seq: i + 1 })) } },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "DeliveryNote", entityId: id, before, after: await snapshot(tx, id) });
    await autoRegister(tx, input.lines, ctx);
    return { id };
  });
}

/** 납품 이력은 지우지 않고 숨긴다(soft delete). 감사 로그로 되살릴 수 있다 */
export async function deleteNote(db: Db, id: string, ctx: Context) {
  await db.$transaction(async (tx) => {
    const { count } = await tx.deliveryNote.updateMany({ where: { id, deletedAt: null }, data: { deletedAt: new Date(), updatedBy: ctx.actorId } });
    if (!count) throw new BusinessError("NOT_FOUND", "이미 삭제되었거나 없는 납품확인서입니다. 이력을 새로 고치세요.");
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "DeliveryNote", entityId: id, before: await snapshot(tx, id) });
  });
}

const DUP = (pn: string) => new BusinessError("DUPLICATE", `이미 등록된 P/N 입니다(${pn}). 목록에서 그 품목을 수정하세요.`, "pn");
const taken = (tx: Tx, pn: string, exceptId = "") =>
  tx.$queryRaw<{ pn: string }[]>`SELECT pn FROM "Product" WHERE lower(btrim(pn)) = lower(btrim(${pn})) AND id::text <> ${exceptId} LIMIT 1`;

export async function addProduct(db: Db, input: ProductInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    if ((await taken(tx, input.pn))[0]) throw DUP(input.pn);
    const row = await tx.product.create({ data: { ...input, source: "직접 등록" } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Product", entityId: row.id, after: row });
  });
}

export async function updateProduct(db: Db, { id, ...input }: ProductInput & { id: string }, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.product.findUnique({ where: { id } });
    if (!before) throw new BusinessError("NOT_FOUND", "없는 품목입니다. 목록을 새로 고치세요.");
    if ((await taken(tx, input.pn, id))[0]) throw DUP(input.pn);
    const after = await tx.product.update({ where: { id }, data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Product", entityId: id, before, after });
  });
}

/** 품목을 지워도 과거 납품확인서는 그대로다(품목 이름을 복사해 저장하므로) */
export async function deleteProducts(db: Db, ids: string[], ctx: Context) {
  return db.$transaction(async (tx) => {
    const rows = await tx.product.findMany({ where: { id: { in: ids } } });
    await tx.product.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    for (const r of rows) await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "Product", entityId: r.id, before: r });
    return { count: rows.length };
  });
}

/** ERP 품목 엑셀(품목코드·품목명 열) 등록: 같은 P/N 은 Description 을 갱신, 없는 P/N 은 추가, 파일에 없는 품목은 그대로 둔다 */
export async function uploadProducts(db: Db, bytes: Uint8Array, file: string, ctx: Context) {
  let rows;
  try {
    rows = await readSheet(bytes, ["품목코드", "품목명"], 50_000);
  } catch (e) {
    if (e instanceof SheetReadError) throw new BusinessError("FILE", e.message.replace("이 화면에서 내려받은 양식을 쓰세요.", "ERP 품목 엑셀을 쓰세요."), "file");
    throw e;
  }
  const items = new Map<string, { pn: string; description: string }>();
  for (const r of rows) {
    const pn = (r.values.품목코드 ?? "").trim(), description = (r.values.품목명 ?? "").trim();
    if (pn && description && pn.length <= 200 && description.length <= 2000) items.set(pn.toLowerCase(), { pn, description });
  }
  if (!items.size) throw new BusinessError("EMPTY", "등록할 품목이 없습니다. 품목코드·품목명 열에 내용이 있는지 확인하세요.", "file");
  return db.$transaction(async (tx) => {
    const result = await tx.$queryRaw<{ added: bigint; updated: bigint }[]>`
      WITH src AS (SELECT * FROM jsonb_to_recordset(${JSON.stringify([...items.values()])}::jsonb) AS x(pn text, description text)),
      up AS (
        INSERT INTO "Product"(id, pn, description, source, "updatedAt")
        SELECT gen_random_uuid(), pn, description, 'ERP', now() FROM src
        ON CONFLICT ((lower(btrim(pn)))) DO UPDATE SET description = EXCLUDED.description, "updatedAt" = now()
          WHERE "Product".description IS DISTINCT FROM EXCLUDED.description
        RETURNING (xmax = 0) AS inserted
      )
      SELECT count(*) FILTER (WHERE inserted) AS added, count(*) FILTER (WHERE NOT inserted) AS updated FROM up`;
    const summary = { file, rows: items.size, added: Number(result[0]!.added), updated: Number(result[0]!.updated) };
    await recordAudit(tx, { actorId: ctx.actorId, action: "IMPORT", entity: "Product", entityId: randomUUID(), after: summary });
    return summary;
  }, { maxWait: 15_000, timeout: 120_000 });
}
