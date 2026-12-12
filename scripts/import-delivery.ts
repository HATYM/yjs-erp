/**
 * NAS 납품확인서 시스템(delivery.db, SQLite)의 납품 이력과 품목 리스트를 통합 시스템 DB 로 옮긴다.
 *
 *   npm run delivery:import -- "<delivery.db 경로>" <등록자 이메일>
 *
 * - 접속: MIGRATE_DATABASE_URL (yjs_owner). 운영에 옮길 때는 운영 접속 정보로 실행한다(docs/DEPLOY.md).
 * - 다시 실행해도 된다: 이미 옮긴 이력(legacyId)과 이미 있는 P/N 은 건너뛴다.
 * - 한 건이라도 형식이 틀리면 아무것도 저장하지 않고 틀린 번호를 알려 준다.
 * - 원본의 계정·비밀번호·작업 로그는 옮기지 않는다(통합 시스템 계정과 감사 로그를 쓴다).
 * - 실제 거래 데이터이므로 delivery.db 를 저장소 안에 복사하지 말 것.
 */
import "dotenv/config";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { createDb } from "../src/lib/db";
import { createNoteSchema, type NoteInput } from "../src/modules/delivery/schema";
import { backfillFromNotes } from "../src/modules/delivery/server/services";

type Body = { fields: Record<string, string>; rows: string[][]; cut?: boolean; companyMode?: string };

export function convertRecord(body: Body): { ok: true; input: NoteInput } | { ok: false; error: string } {
  const f = body.fields ?? {};
  const parsed = createNoteSchema.safeParse({
    noteDate: f.date, companyMode: body.companyMode === "manual" ? "manual" : "default",
    senderCompany: f.company, senderAddress: f.address, senderName: f.sender, senderPhone: f.phone ?? "",
    method: f.method, boxCount: f.box, destAddress: f.dest ?? "", receiverCompany: f.receiver,
    receiverName: f.person ?? "", receiverTitle: f.position ?? "", receiverPhone: f.contact ?? "", cutLine: body.cut !== false,
    lines: (body.rows ?? []).map(([pn = "", description = "", quantity = ""]) => ({ pn, description, quantity })),
  });
  return parsed.success ? { ok: true, input: parsed.data } : { ok: false, error: parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join(", ") };
}

const stampOr = (v: string | null, fallback: Date) => (v && !Number.isNaN(Date.parse(v)) ? new Date(v) : fallback);

async function main() {
  const [file, email] = process.argv.slice(2);
  const url = process.env.MIGRATE_DATABASE_URL;
  if (!file || !email) throw new Error('사용법: npm run delivery:import -- "<delivery.db 경로>" <등록자 이메일>');
  if (!url) throw new Error("MIGRATE_DATABASE_URL 이 없습니다. scripts/setup-db.ps1 을 먼저 실행하세요.");

  const sqlite = new DatabaseSync(file, { readOnly: true });
  const records = sqlite.prepare("SELECT id, owner, created, body FROM records ORDER BY id").all() as { id: number; owner: string; created: string; body: string }[];
  const products = sqlite.prepare("SELECT * FROM products ORDER BY pn").all() as { pn: string; des: string; source: string | null; created: string | null; modified: string | null }[];
  sqlite.close();

  const notes: { legacyId: number; owner: string; created: Date; input: NoteInput }[] = [];
  const bad: string[] = [];
  for (const r of records) {
    const c = convertRecord(JSON.parse(r.body) as Body);
    if (c.ok) notes.push({ legacyId: r.id, owner: r.owner, created: stampOr(r.created, new Date()), input: c.input });
    else bad.push(`  #${r.id}: ${c.error}`);
  }
  if (bad.length) throw new Error(`형식이 맞지 않는 납품 이력 ${bad.length}건이 있어 아무것도 옮기지 않았습니다.\n${bad.join("\n")}`);

  const db = createDb(url);
  try {
    const actor = await db.user.findUnique({ where: { email: email.toLowerCase() } });
    if (!actor) throw new Error(`${email} 사용자가 없습니다. 설정 › 사용자·권한에 있는 이메일을 쓰세요.`);
    const now = new Date();
    const summary = await db.$transaction(async (tx) => {
      let addedNotes = 0, addedProducts = 0;
      for (const n of notes) {
        if (await tx.deliveryNote.findUnique({ where: { legacyId: n.legacyId }, select: { id: true } })) continue;
        const { lines, noteDate, ...rest } = n.input;
        await tx.deliveryNote.create({
          data: {
            ...rest, noteDate: new Date(`${noteDate}T00:00:00Z`), legacyId: n.legacyId, createdBy: actor.id, updatedBy: actor.id, createdAt: n.created,
            lines: { create: lines.map((l, i) => ({ ...l, seq: i + 1 })) },
          },
        });
        addedNotes++;
      }
      for (const p of products) {
        const pn = p.pn.trim(), description = p.des.trim();
        if (!pn || !description) continue;
        const rows = await tx.$queryRaw<{ id: string }[]>`
          INSERT INTO "Product"(id, pn, description, source, "createdAt", "updatedAt")
          VALUES (${randomUUID()}::uuid, ${pn}, ${description}, ${p.source ?? "기존"}, ${stampOr(p.created, now)}, ${stampOr(p.modified, now)})
          ON CONFLICT ((lower(btrim(pn)))) DO NOTHING RETURNING id::text`;
        addedProducts += rows.length;
      }
      // 받는 곳은 거래처 DB로, 보내는 담당자는 담당자 목록으로(이미 있으면 건너뜀)
      const filled = await backfillFromNotes(tx);
      const result = { file: file.split(/[\\/]/).pop(), records: records.length, addedNotes, products: products.length, addedProducts, addedContacts: filled.contacts, addedSenders: filled.senders };
      await tx.auditLog.create({ data: { actorId: actor.id, action: "IMPORT", entity: "DeliveryNote", entityId: randomUUID(), after: result } });
      return result;
    }, { maxWait: 15_000, timeout: 600_000 });
    console.log(`납품 이력 ${summary.records}건 중 ${summary.addedNotes}건, 품목 ${summary.products}개 중 ${summary.addedProducts}개를 옮겼습니다. 거래처 ${summary.addedContacts}개, 보내는 담당자 ${summary.addedSenders}명을 새로 넣었습니다.`);
  } finally {
    await db.$disconnect();
  }
}

if (process.argv[1]?.replace(/\\/g, "/").endsWith("scripts/import-delivery.ts")) {
  main().catch((e: unknown) => { console.error(e instanceof Error ? e.message : e); process.exit(1); });
}
