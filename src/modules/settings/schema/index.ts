import { z } from "zod";

export const changePasswordSchema = z.object({
  current: z.string().min(1, "현재 비밀번호를 입력하세요.").max(128),
  next: z.string().min(10, "새 비밀번호는 10자 이상이어야 합니다.").max(128, "비밀번호는 128자 이하로 입력하세요."),
  confirm: z.string(),
}).refine((v) => v.next === v.confirm, { path: ["confirm"], message: "새 비밀번호와 다릅니다. 같은 값을 입력하세요." })
  .refine((v) => v.next !== v.current, { path: ["next"], message: "현재 비밀번호와 다른 비밀번호를 입력하세요." });
export type ChangePasswordInput = z.output<typeof changePasswordSchema>;
