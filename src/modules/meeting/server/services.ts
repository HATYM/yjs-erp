import { randomUUID } from "node:crypto";
import { toDbDate } from "@/lib/clock";
import type { Db, Tx } from "@/lib/db";
import { BusinessError } from "@/lib/errors";
import { recordAudit } from "@/modules/audit";
import type { MeetingInput, UpdateMeetingInput } from "../schema";

// 권한은 검사하지 않는다. actions.ts 의 authorizedAction 을 통해서만 호출할 것.
type Context = { actorId: string };

const optDate = (v: string) => (v ? toDbDate(v) : null);
function meetingData(input: MeetingInput) {
  const { meetingDate, nextDate, ...rest } = input;
  delete (rest as Partial<MeetingInput>).tasks;
  return { ...rest, meetingDate: toDbDate(meetingDate), nextDate: optDate(nextDate) };
}
const taskRows = (tasks: MeetingInput["tasks"]) => tasks.map((t, i) => ({ ...t, dueDate: optDate(t.dueDate), seq: i + 1 }));
const snapshot = (tx: Tx, id: string) => tx.meeting.findUnique({
  where: { id }, include: { tasks: { orderBy: { seq: "asc" }, select: { content: true, owner: true, dueDate: true, done: true } } },
});
const GONE = () => new BusinessError("NOT_FOUND", "이미 삭제되었거나 없는 회의록입니다. 목록을 새로 고치세요.");

export async function createMeeting(db: Db, input: MeetingInput, ctx: Context) {
  const id = randomUUID();
  return db.$transaction(async (tx) => {
    await tx.meeting.create({ data: { ...meetingData(input), id, createdBy: ctx.actorId, updatedBy: ctx.actorId, tasks: { create: taskRows(input.tasks) } } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "CREATE", entity: "Meeting", entityId: id, after: await snapshot(tx, id) });
    return { id };
  });
}

export async function updateMeeting(db: Db, { id, version, ...input }: UpdateMeetingInput, ctx: Context) {
  return db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Meeting" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await snapshot(tx, id);
    if (!before || before.deletedAt) throw GONE();
    if (before.version !== version) throw new BusinessError("CONFLICT", "그사이 다른 사람이 수정했습니다. 회의록을 다시 연 뒤 수정하세요.");
    await tx.meetingTask.deleteMany({ where: { meetingId: id } });
    await tx.meeting.update({
      where: { id },
      data: { ...meetingData(input), version: { increment: 1 }, updatedBy: ctx.actorId, tasks: { create: taskRows(input.tasks) } },
    });
    await recordAudit(tx, { actorId: ctx.actorId, action: "UPDATE", entity: "Meeting", entityId: id, before, after: await snapshot(tx, id) });
    return { id };
  });
}

/**
 * 회의록은 지우지 않고 숨긴다(soft delete). 감사 로그로 되살릴 수 있다.
 * anyone=false 면 작성자 본인 것만 지울 수 있다(관리자는 anyone=true).
 */
export async function deleteMeeting(db: Db, id: string, ctx: Context, { anyone }: { anyone: boolean }) {
  await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "Meeting" WHERE id = ${id}::uuid FOR UPDATE`;
    const before = await snapshot(tx, id);
    if (!before || before.deletedAt) throw GONE();
    if (!anyone && before.createdBy !== ctx.actorId) throw new BusinessError("FORBIDDEN", "본인이 작성한 회의록만 삭제할 수 있습니다. 삭제가 필요하면 관리자에게 요청하세요.");
    await tx.meeting.update({ where: { id }, data: { deletedAt: new Date(), updatedBy: ctx.actorId } });
    await recordAudit(tx, { actorId: ctx.actorId, action: "DELETE", entity: "Meeting", entityId: id, before });
  });
}
