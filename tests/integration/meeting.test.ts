import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { seedBase } from "../../prisma/seed-data";
import { parseMeetingFilter } from "@/modules/meeting/lib";
import { addMembersSchema, createMeetingSchema, updateMeetingSchema } from "@/modules/meeting/schema";
import { getMeeting, listMeetings, listMembers } from "@/modules/meeting/server/queries";
import { addMembers, createMeeting, deleteMeeting, deleteMember, updateMeeting, updateMember } from "@/modules/meeting/server/services";
import { app, close, owner, reset } from "./helpers";

let ctx: { actorId: string };
let other: { actorId: string };
beforeEach(async () => {
  await reset();
  ctx = { actorId: (await seedBase(owner)).user.id };
  other = { actorId: (await owner.user.create({ data: { name: "영업2", email: "sales2@example.test", role: "SALES" } })).id };
});
afterAll(close);

const meeting = (extra: object = {}) => createMeetingSchema.parse({
  meetingDate: "2026-12-10", startTime: "14:00", endTime: "15:30", kind: "주간", method: "대면", place: "본사 회의실", title: "12월 2주차 영업 주간 회의",
  attendees: "하태영 대표, 홍길동 주임", agenda: "용량 산정", discussion: "현재 80% 사용", decisions: "견적 제출",
  tasks: [{ content: "견적서 발송", owner: "하태영", dueDate: "2026-12-12" }], nextDate: "2026-12-20", ...extra,
});

describe("회의록", () => {
  it("등록·수정(할 일 통째로 교체)·충돌·삭제(soft)가 감사 로그에 남는다", async () => {
    const { id } = await createMeeting(app, meeting(), ctx);
    const m = (await getMeeting(app, id))!;
    expect(m).toMatchObject({ meetingDate: "2026-12-10", startTime: "14:00", nextDate: "2026-12-20", creatorName: "시드", version: 1, tasks: [{ content: "견적서 발송", dueDate: "2026-12-12", done: false }] });
    await updateMeeting(app, updateMeetingSchema.parse({ ...m, nextDate: "", tasks: [{ ...m.tasks[0], done: true }, { content: "데모 장비 준비", owner: "", dueDate: "" }] }), other);
    await expect(updateMeeting(app, updateMeetingSchema.parse({ ...m, title: "늦은 수정" }), ctx)).rejects.toMatchObject({ code: "CONFLICT" });
    const after = (await getMeeting(app, id))!;
    expect(after).toMatchObject({ version: 2, nextDate: "", updaterName: "영업2", tasks: [{ content: "견적서 발송", done: true }, { content: "데모 장비 준비", dueDate: "" }] });
    expect(await owner.meetingTask.count()).toBe(2);
    // 남이 쓴 회의록은 관리자(anyone)만 지운다
    await expect(deleteMeeting(app, id, other, { anyone: false })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await deleteMeeting(app, id, ctx, { anyone: false });
    expect(await getMeeting(app, id)).toBeNull();
    expect(await owner.meeting.count()).toBe(1); // 행은 남는다
    await expect(deleteMeeting(app, id, ctx, { anyone: true })).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(updateMeeting(app, updateMeetingSchema.parse({ ...after }), ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await owner.auditLog.findMany({ where: { entity: "Meeting" }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "UPDATE", "DELETE"]);
  });

  it("목록: 기간·회의 종류·검색어(할 일 포함)·미완료 할 일, 최근 회의가 위", async () => {
    await createMeeting(app, meeting(), ctx);
    await createMeeting(app, meeting({ meetingDate: "2026-12-01", kind: "월간", title: "11월 월간 실적 점검", tasks: [{ content: "계약서 검토", done: true }] }), ctx);
    const gone = await createMeeting(app, meeting({ meetingDate: "2026-12-05", kind: "수시" }), ctx);
    await deleteMeeting(app, gone.id, ctx, { anyone: true });
    const all = await listMeetings(app, parseMeetingFilter({}));
    expect(all.count).toBe(2);
    expect(all.rows.map((r) => [r.meetingDate, r.taskTotal, r.taskOpen, r.creatorName])).toEqual([["2026-12-10", 1, 1, "시드"], ["2026-12-01", 1, 0, "시드"]]);
    const count = async (p: Record<string, string>) => (await listMeetings(app, parseMeetingFilter(p))).count;
    expect(await count({ from: "2026-12-05" })).toBe(1);
    expect(await count({ to: "2026-12-05" })).toBe(1);
    expect(await count({ kind: "월간" })).toBe(1);
    expect(await count({ kind: "수시" })).toBe(0); // 삭제한 회의록
    expect(await count({ kind: "없는종류" })).toBe(2); // 잘못된 값은 무시
    expect(await count({ q: "계약서 실적" })).toBe(1);
    expect(await count({ q: "홍길동" })).toBe(2);
    expect(await count({ q: "100%" })).toBe(0);
    expect(await count({ open: "1" })).toBe(1);
  });

  it("참석자 목록: 여러 명 추가(중복 건너뜀), 순서·이름 수정, 중복 금지, 삭제가 감사 로그에", async () => {
    expect(addMembersSchema.parse({ names: " 가참석,나참석\n\n다참석 " }).names).toEqual(["가참석", "나참석", "다참석"]);
    expect(addMembersSchema.safeParse({ names: " , " }).success).toBe(false);
    expect(await addMembers(app, ["가참석", "나참석"], ctx)).toEqual({ added: 2, existed: 0 });
    expect(await addMembers(app, ["가참석 ", "다참석"], ctx)).toEqual({ added: 1, existed: 1 });
    const [a, b, c] = await listMembers(app);
    expect([a, b, c].map((m) => [m!.name, m!.sortOrder])).toEqual([["가참석", 1], ["나참석", 2], ["다참석", 3]]);
    await updateMember(app, { id: c!.id, name: "다참석", sortOrder: 0 }, ctx);
    expect((await listMembers(app))[0]!.name).toBe("다참석");
    await expect(updateMember(app, { id: c!.id, name: "가참석", sortOrder: 0 }, ctx)).rejects.toMatchObject({ code: "DUPLICATE" });
    await deleteMember(app, b!.id, ctx);
    await expect(deleteMember(app, b!.id, ctx)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listMembers(app)).map((m) => m.name)).toEqual(["다참석", "가참석"]);
    expect((await owner.auditLog.findMany({ where: { entity: "MeetingMember" }, orderBy: { id: "asc" } })).map((l) => l.action)).toEqual(["CREATE", "CREATE", "CREATE", "UPDATE", "DELETE"]);
  });

  it("입력 검증과 DB 제약: 필수 칸, 시각 순서, 종류·방식, 앱 계정은 실제 삭제 불가", async () => {
    const bad = createMeetingSchema.safeParse({ meetingDate: "2026-12-10", kind: "격주", method: "메일", title: " ", startTime: "15:00", endTime: "14:00", tasks: [{ content: "" }] });
    expect(bad.success).toBe(false);
    const paths = bad.error!.issues.map((i) => i.path.join("."));
    expect(paths).toEqual(expect.arrayContaining(["kind", "method", "title", "tasks.0.content"]));
    expect(createMeetingSchema.safeParse({ ...meeting(), startTime: "15:00", endTime: "14:00" }).error!.issues[0]!.path).toEqual(["endTime"]);
    const { id } = await createMeeting(app, meeting(), ctx);
    await expect(app.$executeRaw`DELETE FROM "Meeting" WHERE id = ${id}::uuid`).rejects.toThrow();
    await expect(app.$executeRaw`UPDATE "Meeting" SET method = '메일' WHERE id = ${id}::uuid`).rejects.toThrow();
    await expect(app.$executeRaw`UPDATE "Meeting" SET kind = '격주' WHERE id = ${id}::uuid`).rejects.toThrow();
  });
});
