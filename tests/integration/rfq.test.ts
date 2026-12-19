import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { seedBase } from "../../prisma/seed-data";
import { runAction } from "@/lib/action-core";
import { parseRfqFilter } from "@/modules/rfq/lib";
import { addVendorsSchema, createRfqSchema, sendRfqSchema, updateRfqSchema, updateVendorSchema } from "@/modules/rfq/schema";
import { getRfq, listRfqs, listVendors } from "@/modules/rfq/server/queries";
import { addVendors, createRfq, deleteRfq, deleteVendor, sendRfq, updateRfq, updateVendor } from "@/modules/rfq/server/services";
import { app, close, owner, reset } from "./helpers";

let ctx: { actorId: string; today: string };
let v: Record<string, string>;
beforeEach(async () => {
  await reset();
  const base = await seedBase(owner);
  await owner.user.update({ where: { id: base.user.id }, data: { email: "staff@example.test", phone: "010-1111-2222" } });
  ctx = { actorId: base.user.id, today: "2026-12-18" };
  await addVendors(app, addVendorsSchema.parse({ vendors: [
    { sourcing: "국내", name: "가업체", contact: "홍길동", title: "팀장", email: "A@example.test" },
    { sourcing: "해외", name: "나업체", contact: "김철수", title: "님", email: "b@example.test" },
    { sourcing: "국내", name: "다업체", contact: "", title: "", email: "c@example.test" },
  ] }).vendors, ctx);
  v = Object.fromEntries((await listVendors(app, { activeOnly: false })).map((x) => [x.name, x.id]));
});
afterAll(close);

const input = (extra: object = {}) => createRfqSchema.parse({
  title: "[견적요청_용진솔루션] HPE 디스크", dueDate: "2026-12-24", note: "",
  lines: [{ condition: "New", pn: "870759-B21", pn2: "", itemName: "HPE 900GB SAS", quantity: "1,000", note: "" }], ...extra,
});
type Sent = { to: string; subject: string; text: string; replyTo?: string; fromName?: string; attachments?: { filename: string; content: Buffer }[] };

describe("견적 업체 목록", () => {
  it("붙여넣기 일괄 등록: 이메일 소문자, 같은 이메일은 건너뜀, 수정·중복 거부, 보낸 업체는 숨겨 지우고 다시 추가하면 되살아남", async () => {
    expect((await listVendors(app, { activeOnly: false })).map((x) => [x.sourcing, x.name, x.email])).toEqual([["국내", "가업체", "a@example.test"], ["국내", "다업체", "c@example.test"], ["해외", "나업체", "b@example.test"]]);
    expect(await addVendors(app, addVendorsSchema.parse({ vendors: [{ sourcing: "국내", name: "가업체2", email: "a@EXAMPLE.test " }, { sourcing: "해외", name: "라업체", email: "d@example.test" }] }).vendors, ctx)).toEqual({ added: 1, updated: ["가업체2"], same: 0 });
    expect((await listVendors(app, { activeOnly: false })).find((x) => x.email === "a@example.test")).toMatchObject({ name: "가업체2", contact: "" });
    expect(await addVendors(app, addVendorsSchema.parse({ vendors: [{ sourcing: "국내", name: "가업체2", email: "a@example.test" }] }).vendors, ctx)).toEqual({ added: 0, updated: [], same: 1 });
    await expect(updateVendor(app, updateVendorSchema.parse({ id: v["다업체"], sourcing: "국내", name: "다업체", contact: "", title: "", email: "b@example.test", isActive: true }), ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    await updateVendor(app, updateVendorSchema.parse({ id: v["다업체"], sourcing: "해외", name: "다업체", contact: "이영희", title: "대리", email: "c@example.test", isActive: false }), ctx);
    expect((await listVendors(app, { activeOnly: true })).map((x) => x.name)).not.toContain("다업체");
    const { id } = await createRfq(app, input(), ctx);
    await sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [v["가업체"]] }), ctx, async () => {});
    await deleteVendor(app, v["가업체"]!, ctx);
    expect((await listVendors(app, { activeOnly: false })).map((x) => x.email)).not.toContain("a@example.test");
    expect(await app.rfqSend.findFirst({ where: { vendorId: v["가업체"] } })).toMatchObject({ partnerName: "가업체2", email: "a@example.test" });
    await expect(deleteVendor(app, v["가업체"]!, ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [v["가업체"]] }), ctx, async () => {})).rejects.toMatchObject({ code: "VENDOR" });
    const ra = (await listVendors(app, { activeOnly: false })).find((x) => x.name === "라업체")!.id;
    await expect(updateVendor(app, updateVendorSchema.parse({ id: ra, sourcing: "해외", name: "라업체", contact: "", title: "", email: "a@example.test", isActive: true }), ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    expect(await addVendors(app, addVendorsSchema.parse({ vendors: [{ sourcing: "해외", name: "가업체3", email: "a@example.test" }] }).vendors, ctx)).toEqual({ added: 1, updated: [], same: 0 });
    expect((await listVendors(app, { activeOnly: true })).find((x) => x.email === "a@example.test")).toMatchObject({ id: v["가업체"], name: "가업체3", sourcing: "해외", isActive: true });
    await deleteVendor(app, v["나업체"]!, ctx);
    expect(await app.rfqVendor.findUnique({ where: { id: v["나업체"]! } })).toBeNull();
    expect(addVendorsSchema.safeParse({ vendors: [{ sourcing: "기타", name: "x", email: "x@example.test" }] }).success).toBe(false);
  });
});

describe("견적요청 저장", () => {
  it("날짜별 번호를 동시에 매겨도 겹치지 않고, 수정·충돌·삭제가 감사 로그에 남는다", async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => createRfq(app, input(), ctx)));
    expect(made.map((m) => m.rfqNo).sort()).toEqual(["261218#01", "261218#02", "261218#03", "261218#04", "261218#05"]);
    expect((await createRfq(app, input(), { ...ctx, today: "2026-12-19" })).rfqNo).toBe("261219#01");
    const r = (await getRfq(app, made[0]!.id))!;
    expect(r).toMatchObject({ dueDate: "2026-12-24", lines: [{ quantity: 1000, pn: "870759-B21", condition: "New" }] });
    const upd = (extra: object) => updateRfq(app, updateRfqSchema.parse({ ...r, lines: r.lines.map((l) => ({ ...l, quantity: String(l.quantity) })), ...extra }), ctx);
    await upd({ title: "바뀐 제목", lines: [{ condition: "Bulk", itemName: "추가 품목", quantity: "2" }, { condition: "Renew", pn: "X1", quantity: "3" }] });
    await expect(upd({ title: "늦은 수정" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getRfq(app, r.id))!.lines.map((l) => l.condition)).toEqual(["Bulk", "Renew"]);
    await deleteRfq(app, r.id, ctx, { anyone: false });
    expect(await getRfq(app, r.id)).toBeNull();
    expect((await owner.auditLog.findMany({ where: { entityId: r.id }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });
  it("검증: 품목 없음, 수량 오류, 제품명·P/N 없음, 제목 OOO, Condition 정리", () => {
    expect(createRfqSchema.safeParse({ title: "[견적요청_용진솔루션] 제조사_OOO", lines: [{ itemName: "a", quantity: "1" }] }).success).toBe(false);
    expect(createRfqSchema.parse({ title: "x", lines: [{ condition: "refur,new", itemName: "a", quantity: "1" }] }).lines[0]!.condition).toBe("New, Refur");
    expect(createRfqSchema.safeParse({ title: "x", lines: [] }).success).toBe(false);
    for (const line of [{ itemName: "a", quantity: "0" }, { itemName: "a", quantity: "1.5" }, { condition: "New", quantity: "1" }])
      expect(createRfqSchema.safeParse({ title: "x", lines: [line] }).success).toBe(false);
  });
  it("남이 만든 요청은 관리자만 지운다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    const other = (await owner.user.create({ data: { name: "영업2", email: "s2@example.test", role: "SALES" } })).id;
    await expect(deleteRfq(app, id, { ...ctx, actorId: other }, { anyone: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await deleteRfq(app, id, { ...ctx, actorId: other }, { anyone: true });
  });
});

describe("견적요청 메일 발송", () => {
  it("업체마다 따로, 인사말에 담당자·직함, 답장은 보낸 직원, 엑셀 첨부. 한 곳이 실패해도 나머지는 보내고 기록한다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    const sent: Sent[] = [];
    const fake = async (m: Sent) => { if (m.to.startsWith("b@")) throw new Error("메일 서버에 연결하지 못했습니다(ETIMEDOUT)."); sent.push(m); };
    const r1 = await sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [v["가업체"], v["나업체"], v["가업체"]] }), ctx, fake);
    expect(r1.map((r) => [r.vendorName, r.ok])).toEqual([["가업체", true], ["나업체", false]]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "a@example.test", replyTo: "staff@example.test", fromName: expect.any(String), subject: "[견적요청_용진솔루션] HPE 디스크 (261218#01)" });
    expect(sent[0]!.text.split("\n")[0]).toBe("가업체 홍길동 팀장님, 안녕하세요.");
    // 보내는 사람은 보낸 직원의 이름(로그인 정보)
    expect(sent[0]!.fromName).toBe((await owner.user.findFirstOrThrow({ where: { email: "staff@example.test" } })).name);
    expect(sent[0]!.text.split("\n").at(-1)).toMatch(/ 드림$/);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(sent[0]!.attachments![0]!.content).buffer);
    expect(wb.worksheets[0]!.getCell("A3").value).toBe("To: 가업체");
    expect(wb.worksheets[0]!.getCell("E4").value).toBe(`${(await owner.user.findFirstOrThrow({ where: { email: "staff@example.test" } })).name}(010-1111-2222, staff@example.test)`);
    expect(sent[0]!.attachments![0]!.filename).toBe("[견적요청_용진솔루션] HPE 디스크 261218#01.xlsx");

    await sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [v["나업체"]] }), ctx, async (m) => { sent.push(m); });
    expect(sent[1]!.text.split("\n")[0]).toBe("나업체 김철수 님, 안녕하세요.");
    const d = (await getRfq(app, id))!;
    expect(d.sends.map((s) => [s.partnerName, s.ok])).toEqual([["나업체", true], ["나업체", false], ["가업체", true]]);
    expect((await listRfqs(app, parseRfqFilter({}))).rows[0]).toMatchObject({ sentOk: 2, sentFail: 0 });
    expect((await listRfqs(app, parseRfqFilter({ q: "나업체" }))).count).toBe(1);
    expect((await owner.auditLog.findMany({ where: { action: "SEND" } })).map((l) => l.after)).toEqual([
      { rfqNo: "261218#01", sent: ["가업체"], failed: ["나업체"] }, { rfqNo: "261218#01", sent: ["나업체"], failed: [] }]);
    await expect(app.rfqSend.deleteMany()).rejects.toThrow("42501");
  });
  it("사용하지 않는 업체·없는 업체는 거부하고 아무것도 보내지 않는다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    await owner.rfqVendor.update({ where: { id: v["다업체"] }, data: { isActive: false } });
    const sent: Sent[] = [];
    await expect(sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [v["가업체"], v["다업체"]] }), ctx, async (m) => { sent.push(m); })).rejects.toMatchObject({ code: "VENDOR" });
    await expect(sendRfq(app, sendRfqSchema.parse({ id, vendorIds: [crypto.randomUUID()] }), ctx, async (m) => { sent.push(m); })).rejects.toMatchObject({ code: "VENDOR" });
    expect(sent).toHaveLength(0);
    expect(await owner.rfqSend.count()).toBe(0);
    expect(sendRfqSchema.safeParse({ id, vendorIds: [] }).success).toBe(false);
  });
  it("권한: 조회 직원은 발송할 수 없다", async () => {
    const r = await runAction(async () => ({ id: ctx.actorId, role: "VIEWER", mustChangePassword: false, sessionId: "s" }), "rfq.write", z.object({}), async () => "x", {});
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});
