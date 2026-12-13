import { z } from "zod";
import { isDateString } from "@/lib/clock";
import { KINDS, MAX_TASKS, METHODS } from "../lib";

const str = (max: number) => z.string().trim().max(max, `${max}자 이하로 입력하세요.`);
const required = (label: string, max: number) => str(max).min(1, `${label}을(를) 입력하세요.`);
const time = z.string().trim().regex(/^(|([01]\d|2[0-3]):[0-5]\d)$/, "시각을 14:30 처럼 입력하세요.").default("");
const optDate = (label: string) => z.string().trim().refine((v) => v === "" || isDateString(v), `${label}를 2026-12-13 처럼 입력하세요.`).default("");

export const taskSchema = z.object({
  content: required("할 일 내용", 500),
  owner: str(100).default(""),
  dueDate: optDate("기한"),
  done: z.boolean().default(false),
});

export const meetingFields = {
  meetingDate: z.string().refine(isDateString, "회의일자를 2026-12-13 처럼 입력하세요."),
  startTime: time,
  endTime: time,
  kind: z.enum(KINDS, { error: "회의 종류를 주간·월간·분기·연간·수시 중에서 고르세요." }),
  method: z.enum(METHODS, { error: "방식을 대면·화상·전화 중에서 고르세요." }),
  place: str(200).default(""),
  title: required("회의 제목", 200),
  attendees: str(1000).default(""),
  agenda: str(5000).default(""),
  discussion: str(20000).default(""),
  decisions: str(10000).default(""),
  tasks: z.array(taskSchema).max(MAX_TASKS, `할 일은 ${MAX_TASKS}개까지 입력할 수 있습니다.`).default([]),
  nextDate: optDate("다음 회의 일자"),
  nextNote: str(1000).default(""),
  remark: str(5000).default(""),
};
const endAfterStart = (m: { startTime: string; endTime: string }) => !m.startTime || !m.endTime || m.endTime >= m.startTime;
const endMessage = { message: "종료 시각을 시작 시각보다 늦게 입력하세요.", path: ["endTime"] };

export const createMeetingSchema = z.object(meetingFields).refine(endAfterStart, endMessage);
export const updateMeetingSchema = z.object({ ...meetingFields, id: z.uuid(), version: z.number().int().min(1) }).refine(endAfterStart, endMessage);
export const meetingIdSchema = z.object({ id: z.uuid() });
export type MeetingInput = z.output<typeof createMeetingSchema>;
export type UpdateMeetingInput = z.output<typeof updateMeetingSchema>;
