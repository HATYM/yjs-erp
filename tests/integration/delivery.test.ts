import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { toXlsx } from "@/io/xlsx";
import { parseHistoryFilter } from "@/modules/delivery/lib";
import { noteXlsx } from "@/modules/delivery/io/excel";
import { createNoteSchema, updateNoteSchema } from "@/modules/delivery/schema";
import { getNote, listNotes, listStaff, searchProducts, searchRecipients } from "@/modules/delivery/server/queries";
import { addProduct, createNote, deleteNote, deleteProducts, updateNote, uploadProducts } from "@/modules/delivery/server/services";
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

  it("담당자 목록: 사용자 + 이력에만 있는 담당자(가장 최근 연락처)", async () => {
    await createNote(app, note({ noteDate: "2026-12-01", senderName: "김태환", senderPhone: "010-1" }), ctx);
    await createNote(app, note({ noteDate: "2026-12-05", senderName: "김태환 ", senderPhone: "010-2" }), ctx);
    const staff = await listStaff(app);
    expect(staff.filter((s) => s.name === "김태환")).toEqual([{ name: "김태환", phone: "010-2", registered: false }]);
  });

  it("기존 수신처는 같은 묶음을 한 번만, 최근 납품일과 함께", async () => {
    await createNote(app, note({ noteDate: "2026-12-01" }), ctx);
    await createNote(app, note({ noteDate: "2026-12-09" }), ctx);
    await createNote(app, note({ receiverCompany: "넥스트", receiverName: "", receiverTitle: "" }), ctx);
    expect((await searchRecipients(app, "가람 홍길동")).map((r) => [r.receiverCompany, r.noteDate])).toEqual([["가람대학교", "2026-12-09"]]);
    expect(await searchRecipients(app, "")).toHaveLength(2);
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
    const { id } = await createNote(app, note({ lines: [{ pn: "NEW-1", description: "새 품목", quantity: "1" }] }), ctx);
    expect(await deleteProducts(app, (await owner.product.findMany()).map((p) => p.id), ctx)).toEqual({ count: 4 });
    expect((await getNote(app, id))!.lines[0]!.pn).toBe("NEW-1");
  });

  it("원본 엑셀 양식에 채운다(로고 유지, 3줄까지)", async () => {
    const { id } = await createNote(app, note({ lines: [{ pn: "A", description: "가", quantity: "1" }, { pn: "B", description: "나", quantity: "2" }] }), ctx);
    const book = new ExcelJS.Workbook();
    await book.xlsx.load(Buffer.from(await noteXlsx((await getNote(app, id))!)) as unknown as ArrayBuffer);
    const ws = book.worksheets[0]!;
    expect([ws.getCell("C5").value, ws.getCell("E9").value, ws.getCell("G9").value, ws.getCell("E10").value, ws.getCell("F12").value]).toEqual(["주식회사 용진솔루션  하태영", "B", 2, "", 1]);
    expect(ws.getImages()).toHaveLength(1);
    const many = (await getNote(app, id))!;
    await expect(noteXlsx({ ...many, lines: [...many.lines, ...many.lines] })).rejects.toThrow(/3줄/);
  });
});
