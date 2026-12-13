"use server";
import { authorizedAction } from "@/lib/action";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { createMeetingSchema, meetingIdSchema, updateMeetingSchema } from "../schema";
import { createMeeting, deleteMeeting, updateMeeting } from "./services";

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
