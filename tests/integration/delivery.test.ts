import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { toXlsx } from "@/io/xlsx";
import { parseHistoryFilter } from "@/modules/delivery/lib";
import { noteXlsx } from "@/modules/delivery/io/excel";
import { createNoteSchema, updateNoteSchema } from "@/modules/delivery/schema";
import { getNote, listContacts, listNotes, listSenders, searchContacts, searchProducts } from "@/modules/delivery/server/queries";
import { addContact, addProduct, addSender, backfillFromNotes, createNote, deleteContacts, deleteNote, deleteProducts, deleteSender, readNoteLines, updateContact, updateNote, updateSender, uploadContacts, uploadProducts } from "@/modules/delivery/server/services";
import { contactTemplate, lineTemplate, productTemplate } from "@/modules/delivery/io/excel";
import { contactSchema } from "@/modules/delivery/schema";
import { app, close, owner, reset } from "./helpers";

let ctx: { actorId: string };
beforeEach(async () => {
  await reset();
  ctx = { actorId: (await seedBase(owner)).user.id };
});
afterAll(close);

const note = (extra: object = {}) => createNoteSchema.parse({
  noteDate: "2026-12-10", senderCompany: "주식회사 용진솔루션", senderAddress: "서울", senderName: "하태영", method: "택배", boxCount: "1",
  receiverCompany: "가람대학교", receiverName: "홍길동", receiverTitle: "주임", destAddress: "부산", lines: [{ pn: "AFF-A250", description: "스토리지", quantity: "2" }], ...extra,
});

describe("납품확인서", () => {
  it("등록·수정·삭제가 감사 로그에 남고, 처음 본 P/N 은 품목에 자동 등록", async () => {
    const { id } = await createNote(app, note(), ctx);
    expect(await owner.product.findMany({ select: { pn: true, source: true } })).toEqual([{ pn: "AFF-A250", source: "자동 등록" }]);
    const n = (await getNote(app, id))!;
    await updateNote(app, updateNoteSchema.parse({ ...n, boxCount: "3", lines: [...n.lines, { pn: "aff-a250 ", description: "다른 이름", quantity: "1" }] }), ctx);
    expect(await owner.product.count()).toBe(1); // 대소문자·공백만 다른 P/N 은 새로 만들지 않는다
    await expect(updateNote(app, updateNoteSchema.parse({ ...n, boxCount: "4" }), ctx)).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getNote(app, id))!).toMatchObject({ boxCount: 3, version: 2, lines: [{ quantity: 2 }, { pn: "aff-a250", quantity: 1 }] });
    await deleteNote(app, id, ctx);
    expect(await getNote(app, id)).toBeNull();
    await expect(deleteNote(app, id, ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await owner.auditLog.findMany({ where: { entity: "DeliveryNote" }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it("이력 조회: 기간·담당자·상세 조건·통합 검색·정렬과 합계", async () => {
    await createNote(app, note(), ctx);
    await createNote(app, note({ noteDate: "2026-12-01", senderName: "김태환", method: "용달", boxCount: "5", receiverCompany: "넥스트", lines: [{ pn: "X-1", description: "랙", quantity: "4" }, { pn: "X-2", description: "케이블", quantity: "6" }] }), ctx);
    const all = await listNotes(app, parseHistoryFilter({}));
    expect(all).toMatchObject({ count: 2, qty: 12, box: 6 });
    expect(all.rows.map((r) => r.noteDate)).toEqual(["2026-12-10", "2026-12-01"]);
    expect((await listNotes(app, parseHistoryFilter({ sort: "asc" }))).rows[0]!.noteDate).toBe("2026-12-01");
    const count = async (p: Record<string, string>) => (await listNotes(app, parseHistoryFilter(p))).count;
    expect(await count({ from: "2026-12-05" })).toBe(1);
    expect(await count({ sender: "김태환" })).toBe(1);
    expect(await count({ pn: "x-2", qty: "6" })).toBe(1);
    expect(await count({ pn: "x-2", qty: "4" })).toBe(0); // 같은 줄이어야 한다
    expect(await count({ q: "케이블 넥스트" })).toBe(1);
    expect(await count({ person: "홍길동 주임" })).toBe(2);
    expect(await count({ q: "100%" })).toBe(0);
    const later = await createNote(app, note({ noteDate: "2026-11-01" }), ctx);
    expect((await listNotes(app, parseHistoryFilter({}), later.id)).rows[0]!.id).toBe(later.id); // 방금 저장한 건이 맨 위
  });

  it("거래처 DB: 등록 시 받는 곳 자동 추가(중복 없이), 직접 등록·수정·중복 금지·삭제, 검색", async () => {
    await createNote(app, note(), ctx);
    await createNote(app, note({ receiverCompany: "가람대학교 ", noteDate: "2026-12-11" }), ctx); // 공백만 다르면 같은 거래처
    expect(await owner.deliveryContact.findMany({ select: { company: true, name: true, title: true, address: true, source: true } }))
      .toEqual([{ company: "가람대학교", name: "홍길동", title: "주임", address: "부산", source: "자동 등록" }]);
    await addContact(app, contactSchema.parse({ company: "넥스트", address: "서울", name: "김", title: "과장", phone: "0212345678" }), ctx);
    await expect(addContact(app, { company: "넥스트 ", address: "서울", name: "김", title: "과장", phone: "02-1234-5678" }, ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    const nx = (await searchContacts(app, "넥스트"))[0]!;
    await updateContact(app, { id: nx.id, company: "넥스트", address: "서울 강남", name: "김", title: "부장", phone: "02-1234-5678" }, ctx);
    await expect(updateContact(app, { id: nx.id, company: "가람대학교", address: "부산", name: "홍길동", title: "주임", phone: "" }, ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    expect((await searchContacts(app, "홍길")).map((c) => c.company)).toEqual(["가람대학교"]);
    expect((await searchContacts(app, "강남 부장")).map((c) => c.title)).toEqual(["부장"]);
    expect(await listContacts(app, "", 50, 1)).toMatchObject({ total: 2, count: 2, pages: 1 });
    expect(await deleteContacts(app, [nx.id], ctx)).toEqual({ count: 1 });
    expect((await owner.auditLog.findMany({ where: { entity: "DeliveryContact" }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "CREATE", "UPDATE", "DELETE"]);
  });

  it("거래처 엑셀 양식으로 올리기: 회사명 없는 줄·이미 있는 거래처는 건너뜀", async () => {
    await addContact(app, { company: "넥스트", address: "서울", name: "김", title: "과장", phone: "010-1111-2222" }, ctx);
    const t = contactTemplate("2026-12-12");
    const file = await toXlsx({ ...t, blankRows: 0, rows: [["넥스트", "서울", "김", "과장", "01011112222"], ["가람", "부산", "홍", "주임", "010 3333 4444"], ["", "주소만", "", "", ""], ["가람", "부산", "홍", "주임", "010-3333-4444"], ["다솜", "대구", "이", "", "010-5555-6666"], ["라온", "광주", "최", "대리", "010-12"]] });
    expect(await uploadContacts(app, file, "c.xlsx", ctx)).toMatchObject({ rows: 3, added: 1, existed: 2, invalid: 3, invalidRows: [6, 8, 9] });
    expect(await owner.deliveryContact.findFirst({ where: { company: "가람" } })).toMatchObject({ title: "주임", phone: "010-3333-4444", source: "엑셀" });
    await expect(uploadContacts(app, await toXlsx(productTemplate("2026-12-12")), "p.xlsx", ctx)).rejects.toMatchObject({ code: "FILE" });
  });

  it("납품품목 엑셀 읽기: 저장하지 않고 칸을 채움, P/N 만 있으면 품목 DB 의 Description, 수량 빈칸은 1", async () => {
    await addProduct(app, { pn: "AB-1", description: "에이비 장비" }, ctx);
    const file = await toXlsx({ ...lineTemplate("2026-12-12"), blankRows: 0, rows: [["ab-1", "", "", ""], ["", "설명만", "1,200", "SN-1"], ["X", "Y", "0", ""], ["", "", "", ""], ["Q", "", "3", ""]] });
    expect(await readNoteLines(app, file)).toEqual({
      lines: [{ pn: "ab-1", description: "에이비 장비", remark: "", quantity: "1" }, { pn: "", description: "설명만", remark: "SN-1", quantity: "1200" }, { pn: "Q", description: "", remark: "", quantity: "3" }],
      skipped: 1, skippedRows: [6],
    });
    expect(await owner.deliveryNote.count()).toBe(0);
    await expect(readNoteLines(app, await toXlsx(contactTemplate("2026-12-12")))).rejects.toMatchObject({ code: "FILE" });
  });

  it("보내는 담당자 목록: 순서대로, 이름 중복 금지, 이력에서 채우기", async () => {
    await addSender(app, { name: "김태환", phone: "010-2", sortOrder: 2 }, ctx);
    await addSender(app, { name: "하태영", phone: "010-1", sortOrder: 1 }, ctx);
    await expect(addSender(app, { name: " 하태영", phone: "", sortOrder: 3 }, ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    const [first] = await listSenders(app);
    expect(first).toMatchObject({ name: "하태영", phone: "010-1" });
    await updateSender(app, { id: first!.id, name: "하태영", phone: "010-9", sortOrder: 9 }, ctx);
    expect((await listSenders(app)).map((s) => s.name)).toEqual(["김태환", "하태영"]);
    await deleteSender(app, first!.id, ctx);
    await createNote(app, note({ senderName: "조미리내", senderPhone: "010-3" }), ctx);
    await owner.deliveryContact.deleteMany();
    expect(await owner.$transaction((tx) => backfillFromNotes(tx))).toEqual({ contacts: 1, senders: 1 });
    expect(await owner.$transaction((tx) => backfillFromNotes(tx))).toEqual({ contacts: 0, senders: 0 });
    expect((await listSenders(app)).map((s) => [s.name, s.phone])).toEqual([["조미리내", "010-3"], ["김태환", "010-2"]]);
  });

  it("품목: 직접 등록 중복 금지, 자동완성 순서, ERP 엑셀 등록/갱신, 삭제해도 납품확인서는 그대로", async () => {
    await addProduct(app, { pn: "AB-1", description: "에이비" }, ctx);
    await addProduct(app, { pn: "XAB-2", description: "포함" }, ctx);
    await addProduct(app, { pn: "Z-9", description: "설명에 ab" }, ctx);
    await expect(addProduct(app, { pn: " ab-1", description: "x" }, ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    expect((await searchProducts(app, "ab-1")).map((p) => p.pn)).toEqual(["AB-1"]);
    expect((await searchProducts(app, "ab")).map((p) => p.pn)).toEqual(["AB-1", "XAB-2", "Z-9"]);
    const file = await toXlsx({ title: "ERP", subtitle: [], columns: [{ header: "품목코드", width: 10, type: "text" }, { header: "품목명", width: 10, type: "text" }], rows: [["ab-1", "에이비 새이름"], ["NEW-1", "새 품목"]] });
    expect(await uploadProducts(app, file, "erp.xlsx", ctx)).toMatchObject({ rows: 2, added: 1, updated: 1 });
    expect((await owner.product.findFirst({ where: { pn: "AB-1" } }))!.description).toBe("에이비 새이름");
    const tpl = await toXlsx({ ...productTemplate("2026-12-12"), blankRows: 0, rows: [["TPL-1", "양식 품목"]] });
    expect(await uploadProducts(app, tpl, "tpl.xlsx", ctx)).toMatchObject({ rows: 1, added: 1 });
    const { id } = await createNote(app, note({ lines: [{ pn: "NEW-1", description: "새 품목", quantity: "1" }] }), ctx);
    expect(await deleteProducts(app, (await owner.product.findMany()).map((p) => p.id), ctx)).toEqual({ count: 5 });
    expect((await getNote(app, id))!.lines[0]!.pn).toBe("NEW-1");
  });

  it("원본 엑셀 양식에 채운다(제목·비고/Serial Number 열, 취급주의 이미지, 용지, 3줄까지)", async () => {
    const { id } = await createNote(app, note({ lines: [{ pn: "A", description: "가", quantity: "1" }, { pn: "B", description: "나", remark: "SN-77", quantity: "2" }] }), ctx);
    const saved = (await getNote(app, id))!;
    expect(saved).toMatchObject({ paperSize: "A4", caution: true, lines: [{ remark: "" }, { remark: "SN-77" }] });
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(await noteXlsx(saved)) as unknown as ArrayBuffer);
    const ws = book.worksheets[0]!;
    expect([ws.getCell("C2").value, ws.getCell("G7").value, ws.getCell("H7").value]).toEqual(["납품확인서", "수량", "비고/Serial Number"]);
    expect([ws.getCell("C5").value, ws.getCell("E9").value, ws.getCell("G9").value, ws.getCell("H9").value, ws.getCell("E10").value, ws.getCell("F12").value]).toEqual(["주식회사 용진솔루션  하태영", "B", 2, "SN-77", "", 1]);
    expect([ws.getImages().length, ws.pageSetup.paperSize, ws.pageSetup.orientation]).toEqual([1, 9, "portrait"]);
    // A5·취급주의 끄기: 저장하고 다시 불러와도 유지, 엑셀은 A5 가로·이미지 없음
    await updateNote(app, { ...note({ paperSize: "A5", caution: false, lines: saved.lines.map((l) => ({ ...l, quantity: String(l.quantity) })) }), id, version: saved.version }, ctx);
    const a5 = (await getNote(app, id))!;
    expect(a5).toMatchObject({ paperSize: "A5", caution: false });
    const book5 = new ExcelJS.Workbook();
    await book5.xlsx.load(Buffer.from(await noteXlsx(a5)) as unknown as ArrayBuffer);
    const ws5 = book5.worksheets[0]!;
    expect([ws5.getImages().length, ws5.pageSetup.paperSize, ws5.pageSetup.orientation]).toEqual([0, 11, "landscape"]);
    const many = (await getNote(app, id))!;
    await expect(noteXlsx({ ...many, lines: [...many.lines, ...many.lines] })).rejects.toThrow(/3줄/);
  });
});
