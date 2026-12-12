import { randomUUID } from "node:crypto";
import { readSheet, SheetReadError } from "@/io/xlsx";
import { CONTACT_HEADERS, LINE_HEADERS, MAX_LINES, PRODUCT_HEADERS } from "../lib";
import { toDbDate } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import { contactSchema, type ContactInput, type NoteInput, type ProductInput, type SenderInput, type UpdateNoteInput } from "../schema";

// 권한은 검사하지 않는다. actions.ts 의 authorizedAction 을 통해서만 호출할 것.
type Context = { actorId: string };

function noteData(input: NoteInput) {
  const { noteDate, ...rest } = input;
  delete (rest as Partial<NoteInput>).lines;
  return { ...rest, noteDate: toDbDate(noteDate) };
}
const snapshot = (tx: Tx, id: string) => tx.deliveryNote.findUnique({ where: { id }, include: { lines: { orderBy: { seq: "asc" }, select: { pn: true, description: true, remark: true, quantity: true } } } });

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

/** 거래처 DB에 없는 받는 곳은 '자동 등록' 으로 넣는다 */
async function autoContact(tx: Tx, n: NoteInput, ctx: Context) {
  const c = { company: n.receiverCompany, address: n.destAddress, name: n.receiverName, title: n.receiverTitle, phone: n.receiverPhone };
  const id = await insertContact(tx, c, "자동 등록");
  if (id) await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "DeliveryContact", entityId: id, after: { ...c, source: "자동 등록" } });
}
const insertContact = async (tx: Tx, c: ContactInput, source: string) => (await tx.$queryRaw<{ id: string }[]>`
  INSERT INTO "DeliveryContact"(company, address, name, title, phone, source) VALUES (${c.company}, ${c.address}, ${c.name}, ${c.title}, ${c.phone}, ${source})
  ON CONFLICT DO NOTHING RETURNING id::text`)[0]?.id;

/**
 * 납품 이력에서 거래처(받는 곳)와 보내는 담당자(가장 최근 연락처)를 채운다. 이미 있는 것은 건너뛴다.
 * NAS 데이터 옮기기(scripts/import-delivery.ts)에서 쓴다.
 */
export async function backfillFromNotes(tx: Tx) {
  const contacts = await tx.$executeRaw`
    INSERT INTO "DeliveryContact"(company, address, name, title, phone, source, "createdAt", "updatedAt")
    SELECT DISTINCT ON (lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")), lower(btrim("destAddress")))
      btrim("receiverCompany"), btrim("destAddress"), btrim("receiverName"), btrim("receiverTitle"), btrim("receiverPhone"), '이력', "createdAt", "createdAt"
    FROM "DeliveryNote" WHERE "deletedAt" IS NULL AND btrim("receiverCompany") <> ''
    ORDER BY lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")), lower(btrim("destAddress")), "noteDate" DESC, "createdAt" DESC
    ON CONFLICT DO NOTHING`;
  const senders = await tx.$executeRaw`
    INSERT INTO "DeliverySender"(name, phone)
    SELECT DISTINCT ON (lower(btrim("senderName"))) btrim("senderName"), btrim("senderPhone")
    FROM "DeliveryNote" WHERE "deletedAt" IS NULL AND btrim("senderName") <> ''
    ORDER BY lower(btrim("senderName")), "noteDate" DESC, "createdAt" DESC
    ON CONFLICT DO NOTHING`;
  return { contacts, senders };
}

export async function createNote(db: Db, input: NoteInput, ctx: Context) {
  const id = randomUUID();
  return db.$transaction(async (tx) => {
    await tx.deliveryNote.create({
      data: { ...noteData(input), id, createdBy: ctx.actorId, updatedBy: ctx.actorId, lines: { create: input.lines.map((l, i) => ({ ...l, seq: i + 1 })) } },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "DeliveryNote", entityId: id, after: await snapshot(tx, id) });
    await autoRegister(tx, input.lines, ctx);
    await autoContact(tx, input, ctx);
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
    await autoContact(tx, input, ctx);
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
  // 이 화면의 양식(SKU(P/N)·Description) 또는 ERP 품목 엑셀(품목코드·품목명)
  const rows = await readEither(bytes, [[PRODUCT_HEADERS.pn, PRODUCT_HEADERS.description], ["품목코드", "품목명"]], 50_000,
    "SKU(P/N)·Description 열이 있는 양식(이 화면의 '엑셀 양식') 또는 ERP 품목 엑셀(품목코드·품목명)을 쓰세요.");
  const items = new Map<string, { pn: string; description: string }>();
  for (const r of rows) {
    const v = r.values;
    const pn = (v[PRODUCT_HEADERS.pn] ?? v.품목코드 ?? "").trim(), description = (v[PRODUCT_HEADERS.description] ?? v.품목명 ?? "").trim();
    if (pn && description && pn.length <= 200 && description.length <= 2000) items.set(pn.toLowerCase(), { pn, description });
  }
  if (!items.size) throw new BusinessError("EMPTY", "등록할 품목이 없습니다. SKU(P/N)·Description 열에 내용이 있는지 확인하세요.", "file");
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

/** 머리글 묶음 중 하나라도 맞으면 읽는다 */
/** 납품품목 엑셀 읽기(저장하지 않음): 작성 화면의 납품품목 칸을 채운다. P/N 만 있으면 품목 DB 의 Description 으로 채운다. */
export async function readNoteLines(db: Db, bytes: Uint8Array) {
  const H = LINE_HEADERS;
  const rows = await readEither(bytes, [[H.pn, H.description, H.quantity]], MAX_LINES * 10, "작성 화면 납품품목의 '엑셀 양식'(SKU(P/N)·Description·수량 열)을 내려받아 입력하세요.");
  const lines: { pn: string; description: string; remark: string; quantity: string }[] = [];
  const skipped: number[] = [];
  for (const r of rows) {
    const v = (k: keyof typeof H) => (r.values[H[k].replace(/\s+/g, "")] ?? "").trim();
    const pn = v("pn").slice(0, 200), description = v("description").slice(0, 2000), q = v("quantity").replace(/[,\s]/g, "") || "1";
    if (!pn && !description) continue;
    if (!/^\d{1,7}$/.test(q) || Number(q) < 1) { skipped.push(r.row); continue; }
    lines.push({ pn, description, remark: v("remark").slice(0, 200), quantity: q });
  }
  if (!lines.length) throw new BusinessError("EMPTY", `불러올 품목이 없습니다. SKU(P/N) 또는 Description 을 채우고 수량은 1 이상 숫자로 쓰세요.${skipped.length ? ` 확인할 줄: ${skipped.slice(0, 10).join(", ")}` : ""}`, "file");
  if (lines.length > MAX_LINES) throw new BusinessError("TOO_MANY", `품목은 ${MAX_LINES}줄까지 올릴 수 있습니다(파일에 ${lines.length}줄). 나눠서 작성하세요.`, "file");
  const need = [...new Set(lines.filter((l) => l.pn && !l.description).map((l) => l.pn.toLowerCase()))];
  if (need.length) {
    const found = await db.$queryRaw<{ k: string; description: string }[]>`SELECT lower(btrim(pn)) AS k, description FROM "Product" WHERE lower(btrim(pn)) = ANY(${need})`;
    const map = new Map(found.map((f) => [f.k, f.description]));
    for (const l of lines) if (l.pn && !l.description) l.description = map.get(l.pn.toLowerCase()) ?? "";
  }
  return { lines, skipped: skipped.length, skippedRows: skipped.slice(0, 10) };
}

async function readEither(bytes: Uint8Array, heads: string[][], max: number, hint: string) {
  for (const [i, h] of heads.entries()) {
    try {
      return await readSheet(bytes, h, max);
    } catch (e) {
      if (!(e instanceof SheetReadError)) throw e;
      if (!e.message.startsWith("머리글") || i === heads.length - 1) throw new BusinessError("FILE", e.message.startsWith("머리글") ? `머리글을 찾지 못했습니다. ${hint}` : e.message, "file");
    }
  }
  throw new BusinessError("FILE", hint, "file");
}

// ── 거래처 DB ─────────────────────────────────────────
const CONTACT_DUP = new BusinessError("DUPLICATE", "회사명·담당자·직함·연락처·주소가 모두 같은 거래처가 이미 있습니다. 목록에서 찾아 쓰세요.", "company");
const contactTaken = (tx: Tx, c: ContactInput, exceptId = "") => tx.$queryRaw<{ id: string }[]>`
  SELECT id::text FROM "DeliveryContact" WHERE lower(btrim(company)) = lower(btrim(${c.company})) AND lower(btrim(name)) = lower(btrim(${c.name}))
    AND lower(btrim(title)) = lower(btrim(${c.title})) AND lower(btrim(phone)) = lower(btrim(${c.phone})) AND lower(btrim(address)) = lower(btrim(${c.address}))
    AND id::text <> ${exceptId} LIMIT 1`;

export async function addContact(db: Db, input: ContactInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    const id = await insertContact(tx, input, "직접 등록");
    if (!id) throw CONTACT_DUP;
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "DeliveryContact", entityId: id, after: { ...input, source: "직접 등록" } });
  });
}

export async function updateContact(db: Db, { id, ...input }: ContactInput & { id: string }, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.deliveryContact.findUnique({ where: { id } });
    if (!before) throw new BusinessError("NOT_FOUND", "없는 거래처입니다. 목록을 새로 고치세요.");
    if ((await contactTaken(tx, input, id))[0]) throw CONTACT_DUP;
    const after = await tx.deliveryContact.update({ where: { id }, data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "DeliveryContact", entityId: id, before, after });
  });
}

/** 거래처를 지워도 과거 납품확인서는 그대로다(받는 곳을 복사해 저장하므로) */
export async function deleteContacts(db: Db, ids: string[], ctx: Context) {
  return db.$transaction(async (tx) => {
    const rows = await tx.deliveryContact.findMany({ where: { id: { in: ids } } });
    await tx.deliveryContact.deleteMany({ where: { id: { in: rows.map((r) => r.id) } } });
    for (const r of rows) await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "DeliveryContact", entityId: r.id, before: r });
    return { count: rows.length };
  });
}

/** 거래처 엑셀 양식 등록: 회사명이 있는 줄만, 다섯 칸이 모두 같은 거래처는 건너뛴다 */
export async function uploadContacts(db: Db, bytes: Uint8Array, file: string, ctx: Context) {
  const H = CONTACT_HEADERS;
  const rows = await readEither(bytes, [[H.company, H.address, H.name, H.title, H.phone]], 20_000, "이 화면의 '엑셀 양식'을 내려받아 입력하세요.");
  const items: ContactInput[] = [];
  const skipped: number[] = [];
  for (const r of rows) {
    const v = (k: keyof typeof H) => r.values[H[k].replace(/\s+/g, "")] ?? "";
    const c = contactSchema.safeParse({ company: v("company"), address: v("address"), name: v("name"), title: v("title"), phone: v("phone") });
    if (c.success) items.push(c.data); else skipped.push(r.row);
  }
  if (!items.length) throw new BusinessError("EMPTY", `등록할 거래처가 없습니다. 다섯 칸(회사명·주소·담당자·직함·연락처)을 모두 채우고 연락처는 010-1234-5678 처럼 입력하세요.${skipped.length ? ` 확인할 줄: ${skipped.slice(0, 10).join(", ")}` : ""}`, "file");
  return db.$transaction(async (tx) => {
    const added = await tx.$executeRaw`
      INSERT INTO "DeliveryContact"(company, address, name, title, phone, source)
      SELECT company, address, name, title, phone, '엑셀' FROM jsonb_to_recordset(${JSON.stringify(items)}::jsonb) AS x(company text, address text, name text, title text, phone text)
      ON CONFLICT DO NOTHING`;
    const summary = { file, rows: items.length, added, existed: items.length - added, invalid: skipped.length, invalidRows: skipped.slice(0, 10) };
    await recordAudit(tx, { actorId: ctx.actorId, action: "IMPORT", entity: "DeliveryContact", entityId: randomUUID(), after: summary });
    return summary;
  }, { maxWait: 15_000, timeout: 120_000 });
}

// ── 보내는 담당자 ─────────────────────────────────────
const SENDER_DUP = (name: string) => new BusinessError("DUPLICATE", `이미 있는 담당자입니다(${name}). 목록에서 수정하세요.`, "name");
const senderTaken = (tx: Tx, name: string, exceptId = "") =>
  tx.$queryRaw<{ id: string }[]>`SELECT id::text FROM "DeliverySender" WHERE lower(btrim(name)) = lower(btrim(${name})) AND id::text <> ${exceptId} LIMIT 1`;

export async function addSender(db: Db, input: SenderInput, ctx: Context) {
  await db.$transaction(async (tx) => {
    if ((await senderTaken(tx, input.name))[0]) throw SENDER_DUP(input.name);
    const row = await tx.deliverySender.create({ data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "DeliverySender", entityId: row.id, after: row });
  });
}

export async function updateSender(db: Db, { id, ...input }: SenderInput & { id: string }, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.deliverySender.findUnique({ where: { id } });
    if (!before) throw new BusinessError("NOT_FOUND", "없는 담당자입니다. 목록을 새로 고치세요.");
    if ((await senderTaken(tx, input.name, id))[0]) throw SENDER_DUP(input.name);
    const after = await tx.deliverySender.update({ where: { id }, data: input });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "DeliverySender", entityId: id, before, after });
  });
}

export async function deleteSender(db: Db, id: string, ctx: Context) {
  await db.$transaction(async (tx) => {
    const before = await tx.deliverySender.findUnique({ where: { id } });
    if (!before) throw new BusinessError("NOT_FOUND", "없는 담당자입니다. 목록을 새로 고치세요.");
    await tx.deliverySender.delete({ where: { id } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "DeliverySender", entityId: id, before });
  });
}
