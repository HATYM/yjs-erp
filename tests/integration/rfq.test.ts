import ExcelJS from "exceljs";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { seedBase } from "../../prisma/seed-data";
import { runAction } from "@/lib/action-core";
import { parseRfqFilter } from "@/modules/rfq/lib";
import { createRfqSchema, sendRfqSchema, updateRfqSchema } from "@/modules/rfq/schema";
import { getRfq, listRfqs, listVendors } from "@/modules/rfq/server/queries";
import { createRfq, deleteRfq, sendRfq, updateRfq } from "@/modules/rfq/server/services";
import { createPartnerSchema } from "@/modules/partners/schema";
import { app, close, owner, reset } from "./helpers";

let ctx: { actorId: string; today: string };
let p: Record<string, string>;
beforeEach(async () => {
  await reset();
  const base = await seedBase(owner);
  await owner.user.update({ where: { id: base.user.id }, data: { email: "staff@example.test", phone: "010-1111-2222" } });
  ctx = { actorId: base.user.id, today: "2026-12-18" };
  p = base.partners;
  await owner.partner.update({ where: { id: p.pA1 }, data: { email: "domestic@example.test", sourcing: "국내" } });
  await owner.partner.update({ where: { id: p.pA2 }, data: { email: "overseas@example.test", sourcing: "해외" } });
});
afterAll(close);

const input = (extra: object = {}) => createRfqSchema.parse({
  title: "HPE 디스크 증설", customerId: p.pB1, dueDate: "2026-12-24", note: "",
  lines: [{ condition: "New", pn: "870759-B21", pn2: "", itemName: "HPE 900GB SAS", quantity: "1,000", note: "" }], ...extra,
});
type Sent = { to: string; subject: string; text: string; replyTo?: string; attachments?: { filename: string; content: Buffer }[] };

describe("견적요청 저장", () => {
  it("날짜별 번호를 동시에 매겨도 겹치지 않고, 수정·충돌·삭제가 감사 로그에 남는다", async () => {
    const made = await Promise.all(Array.from({ length: 5 }, () => createRfq(app, input(), ctx)));
    expect(made.map((m) => m.rfqNo).sort()).toEqual(["261218#01", "261218#02", "261218#03", "261218#04", "261218#05"]);
    expect((await createRfq(app, input(), { ...ctx, today: "2026-12-19" })).rfqNo).toBe("261219#01");
    const r = (await getRfq(app, made[0]!.id))!;
    expect(r).toMatchObject({ customer: "한빛정보통신(주)", dueDate: "2026-12-24", lines: [{ quantity: 1000, pn: "870759-B21" }] });
    const upd = (extra: object) => updateRfq(app, updateRfqSchema.parse({ ...r, lines: r.lines.map((l) => ({ ...l, quantity: String(l.quantity) })), ...extra }), ctx);
    await upd({ title: "바뀐 제목", lines: [{ itemName: "추가 품목", quantity: "2" }, { pn: "X1", quantity: "3" }] });
    await expect(upd({ title: "늦은 수정" })).rejects.toMatchObject({ code: "CONFLICT" });
    expect((await getRfq(app, r.id))!.lines.map((l) => l.itemName || l.pn)).toEqual(["추가 품목", "X1"]);
    await deleteRfq(app, r.id, ctx, { anyone: false });
    expect(await getRfq(app, r.id)).toBeNull();
    expect((await owner.auditLog.findMany({ where: { entityId: r.id }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });
  it("검증: 품목 없음, 수량 오류, 제품명·P/N 없음, 매입처를 고객으로", async () => {
    expect(createRfqSchema.safeParse({ title: "x", lines: [] }).success).toBe(false);
    for (const line of [{ itemName: "a", quantity: "0" }, { itemName: "a", quantity: "1.5" }, { condition: "New", quantity: "1" }])
      expect(createRfqSchema.safeParse({ title: "x", lines: [line] }).success).toBe(false);
    await expect(createRfq(app, input({ customerId: p.pA1 }), ctx)).rejects.toMatchObject({ code: "CUSTOMER" });
  });
  it("남이 만든 요청은 관리자만 지운다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    const other = (await owner.user.create({ data: { name: "영업2", email: "s2@example.test", role: "SALES" } })).id;
    await expect(deleteRfq(app, id, { ...ctx, actorId: other }, { anyone: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await deleteRfq(app, id, { ...ctx, actorId: other }, { anyone: true });
  });
});

describe("견적요청 메일 발송", () => {
  it("업체마다 따로, 국내·해외 업체 모두 한국어, 답장은 보낸 직원, 엑셀 첨부. 한 곳이 실패해도 나머지는 보내고 기록한다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    const sent: Sent[] = [];
    const fake = async (m: Sent) => { if (m.to.startsWith("overseas")) throw new Error("메일 서버에 연결하지 못했습니다(ETIMEDOUT)."); sent.push(m); };
    const r1 = await sendRfq(app, sendRfqSchema.parse({ id, partnerIds: [p.pA1, p.pA2, p.pA1] }), ctx, fake);
    expect(r1.map((r) => [r.partnerName, r.ok])).toEqual([["대한스토리지(주)", true], ["넥스트서버(주)", false]]);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ to: "domestic@example.test", replyTo: "staff@example.test", subject: expect.stringMatching(/^\[견적요청\] 261218#01 /) });
    expect(sent[0]!.text).toContain("010-1111-2222");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(sent[0]!.attachments![0]!.content).buffer);
    expect(wb.worksheets[0]!.getCell("A4").value).toBe("To: 대한스토리지(주)");
    expect(sent[0]!.attachments![0]!.filename).toBe("(견적요청) 261218#01 HPE 디스크 증설.xlsx");

    const r2 = await sendRfq(app, sendRfqSchema.parse({ id, partnerIds: [p.pA2] }), ctx, async (m) => { sent.push(m); });
    expect(r2[0]!.ok).toBe(true);
    expect(sent[1]!.subject).toMatch(/^\[견적요청\] 261218#01 /);
    expect(sent[1]!.text).toContain("넥스트서버(주) 담당자님");
    const d = (await getRfq(app, id))!;
    expect(d.sends.map((s) => [s.partnerName, s.ok, s.language])).toEqual([["넥스트서버(주)", true, "ko"], ["넥스트서버(주)", false, "ko"], ["대한스토리지(주)", true, "ko"]]);
    expect((await listRfqs(app, parseRfqFilter({}))).rows[0]).toMatchObject({ sentOk: 2, sentFail: 0 });
    expect((await listRfqs(app, parseRfqFilter({ q: "넥스트" }))).count).toBe(1);
    expect((await owner.auditLog.findMany({ where: { action: "SEND" } })).map((l) => l.after)).toEqual([
      { rfqNo: "261218#01", sent: ["대한스토리지(주)"], failed: ["넥스트서버(주)"] }, { rfqNo: "261218#01", sent: ["넥스트서버(주)"], failed: [] }]);
    await expect(app.rfqSend.deleteMany()).rejects.toThrow("42501");
    await expect(app.rfqSend.updateMany({ data: { ok: true } })).rejects.toThrow("42501");
  });
  it("이메일 없는 업체·매출처·사용 중지 업체는 거부하고 아무것도 보내지 않는다", async () => {
    const { id } = await createRfq(app, input(), ctx);
    const sent: Sent[] = [];
    const fake = async (m: Sent) => { sent.push(m); };
    await expect(sendRfq(app, sendRfqSchema.parse({ id, partnerIds: [p.pA1, p.pA3] }), ctx, fake)).rejects.toMatchObject({ code: "NO_EMAIL" });
    await expect(sendRfq(app, sendRfqSchema.parse({ id, partnerIds: [p.pB1] }), ctx, fake)).rejects.toMatchObject({ code: "VENDOR" });
    await owner.partner.update({ where: { id: p.pA1 }, data: { isActive: false } });
    await expect(sendRfq(app, sendRfqSchema.parse({ id, partnerIds: [p.pA1] }), ctx, fake)).rejects.toMatchObject({ code: "VENDOR" });
    expect(sent).toHaveLength(0);
    expect(await owner.rfqSend.count()).toBe(0);
    expect(sendRfqSchema.safeParse({ id, partnerIds: [] }).success).toBe(false);
    expect(sendRfqSchema.safeParse({ id, partnerIds: Array.from({ length: 51 }, () => crypto.randomUUID()) }).success).toBe(false);
  });
  it("업체 목록과 소싱 구분: 매입처가 아니면 구분을 비운다", async () => {
    expect((await listVendors(app)).map((v) => [v.name, v.sourcing])).toEqual([["넥스트서버(주)", "해외"], ["대한스토리지(주)", "국내"], ["코어네트웍스(주)", ""]]);
    const base = { name: "x", bizNo: "123-45-67891", ceo: "", contact: "", phone: "", email: "", address: "", memo: "", isActive: true, termDays: 0 };
    expect(createPartnerSchema.parse({ ...base, isSales: true, isPurchase: false, sourcing: "해외" }).sourcing).toBe("");
    expect(createPartnerSchema.parse({ ...base, isSales: false, isPurchase: true, sourcing: "해외" }).sourcing).toBe("해외");
    expect(createPartnerSchema.safeParse({ ...base, isSales: false, isPurchase: true, sourcing: "기타" }).success).toBe(false);
  });
  it("권한: 조회 직원은 발송할 수 없다", async () => {
    const r = await runAction(async () => ({ id: ctx.actorId, role: "VIEWER", mustChangePassword: false, sessionId: "s" }), "rfq.write", z.object({}), async () => "x", {});
    expect(r).toMatchObject({ ok: false, code: "FORBIDDEN" });
  });
});
