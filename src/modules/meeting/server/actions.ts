"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { addMembersSchema, createMeetingSchema, meetingIdSchema, updateMeetingSchema, updateMemberSchema } from "../schema";
import { addMembers, createMeeting, deleteMeeting, deleteMember, updateMeeting, updateMember } from "./services";

const create = authorizedAction("meeting.write", createMeetingSchema, (i, ctx) => createMeeting(getDb(), i, ctx));
const update = authorizedAction("meeting.write", updateMeetingSchema, (i, ctx) => updateMeeting(getDb(), i, ctx));
// 작성자 본인 또는 meeting.delete(관리자)만 지울 수 있다
const remove = authorizedAction("meeting.write", meetingIdSchema, async (i, ctx) => {
  await deleteMeeting(getDb(), i.id, ctx, { anyone: can(ctx.user.role, "meeting.delete") });
  return null;
});

export async function createMeetingAction(raw: unknown) { return create(raw); }
export async function updateMeetingAction(raw: unknown) { return update(raw); }
export async function deleteMeetingAction(raw: unknown) { return remove(raw); }

// 참석자 목록: 회의록을 쓰는 사람이 관리한다(지난 회의록에는 영향 없음)
const addM = authorizedAction("meeting.write", addMembersSchema, (i, ctx) => addMembers(getDb(), i.names, ctx));
const updateM = authorizedAction("meeting.write", updateMemberSchema, async (i, ctx) => { await updateMember(getDb(), i, ctx); return null; });
const deleteM = authorizedAction("meeting.write", meetingIdSchema, async (i, ctx) => { await deleteMember(getDb(), i.id, ctx); return null; });
export async function addMembersAction(raw: unknown) { return addM(raw); }
export async function updateMemberAction(raw: unknown) { return updateM(raw); }
export async function deleteMemberAction(raw: unknown) { return deleteM(raw); }
