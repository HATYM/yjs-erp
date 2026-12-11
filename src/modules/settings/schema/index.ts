import { z } from "zod";
import { ROLES } from "@/lib/permissions";
import { bizNoField } from "@/modules/partners/schema";

export const changePasswordSchema = z.object({
  current: z.string().min(1, "현재 비밀번호를 입력하세요.").max(128),
  next: z.string().min(10, "새 비밀번호는 10자 이상이어야 합니다.").max(128, "비밀번호는 128자 이하로 입력하세요."),
  confirm: z.string(),
}).refine((v) => v.next === v.confirm, { path: ["confirm"], message: "새 비밀번호와 다릅니다. 같은 값을 입력하세요." })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "현재 비밀번호와 다른 비밀번호를 입력하세요." });
export type ChangePasswordInput = z.output<typeof changePasswordSchema>;

export const companySchema = z.object({
  name: z.string().trim().min(1, "상호를 입력하세요.").max(100),
  bizNo: z.union([z.literal(""), bizNoField]),
  ceo: z.string().trim().max(50),
  vatRounding: z.enum(["FLOOR", "ROUND"]),
});
/** 납품확인서 '보내는 담당자' 연락처로 쓴다 */
const phoneField = z.string().trim().max(30, "연락처는 30자 이하로 입력하세요.").regex(/^[0-9+\-() ]*$/, "연락처는 숫자와 - 만 쓰세요. 예: 010-1234-5678").default("");
export const createUserSchema = z.object({
  name: z.string().trim().min(1, "이름을 입력하세요.").max(50),
  phone: phoneField,
  email: z.string().trim().toLowerCase().pipe(z.email("이메일 형식이 맞지 않습니다. 예: name@company.co.kr").max(200)),
  role: z.enum(ROLES),
});
export const updateUserSchema = z.object({ id: z.uuid(), name: z.string().trim().min(1, "이름을 입력하세요.").max(50), phone: phoneField, role: z.enum(ROLES), isActive: z.boolean() });
export const resetPasswordSchema = z.object({ id: z.uuid() });
export type CompanyInput = z.output<typeof companySchema>;
export type CreateUserInput = z.output<typeof createUserSchema>;
export type UpdateUserInput = z.output<typeof updateUserSchema>;
