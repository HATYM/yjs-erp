import { z } from "zod";
import { isDateString } from "@/lib/clock";

const text = (max: number) => z.string().trim().max(max, `${max}자 이하로 입력하세요.`);
const fields = {
  siteName: text(100).min(1, "사이트명을 입력하세요."),
  url: z.string().trim().max(500).refine((v) => v === "" || /^https?:\/\/[^\s]+$/i.test(v), "주소는 http:// 또는 https:// 로 시작해야 합니다."),
  username: text(200),
  recordDate: z.string().refine(isDateString, "일자를 YYYY-MM-DD 형식으로 입력하세요."),
  note1: text(500),
  note2: text(500),
};
const password = z.string().max(500, "비밀번호는 500자 이하로 입력하세요.");

export const createCredentialSchema = z.object({ ...fields, password: password.min(1, "비밀번호를 입력하세요.") });
/** 수정할 때 비밀번호를 비워 두면 기존 값을 유지한다 */
export const updateCredentialSchema = z.object({ ...fields, id: z.uuid(), version: z.number().int(), password });
export const credentialIdSchema = z.object({ id: z.uuid(), version: z.number().int().optional() });

export type CreateCredentialInput = z.output<typeof createCredentialSchema>;
export type UpdateCredentialInput = z.output<typeof updateCredentialSchema>;
