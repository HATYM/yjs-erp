import { z } from "zod";
import { normalizeBizNo } from "../lib";

const text = (max: number) => z.string().trim().max(max, `${max}자 이하로 입력하세요.`);
export const bizNoField = z.string().transform((v, ctx) => {
  const digits = normalizeBizNo(v);
  if (digits) return digits;
  ctx.addIssue({ code: "custom", message: "사업자번호 숫자 10자리를 입력하세요. 예: 123-45-67890" });
  return z.NEVER;
});

const fields = z.object({
  name: text(100).min(1, "상호를 입력하세요."),
  bizNo: bizNoField,
  ceo: text(50), contact: text(50), phone: text(30),
  email: z.union([z.literal(""), z.email("이메일 형식이 맞지 않습니다. 예: name@company.co.kr").max(200)]),
  address: text(300), memo: text(500),
  isSales: z.boolean(), isPurchase: z.boolean(), isActive: z.boolean(),
  /** 매입처 소싱 구분: 국내(국내 재고 운영) · 해외(해외에서 소싱하는 국내 업체). 견적요청 업체 선택 묶음에 쓴다 */
  sourcing: z.enum(["", "국내", "해외"], { error: "소싱 구분을 국내 업체·해외 업체 중에서 고르세요." }).default(""),
  termDays: z.number("결제조건을 숫자로 입력하세요.").int("결제조건은 정수로 입력하세요.").min(0, "0일 이상 입력하세요.").max(3650, "3650일 이하로 입력하세요."),
});
const hasType = (p: { isSales: boolean; isPurchase: boolean }) => p.isSales || p.isPurchase;
/** 매입처가 아니면 소싱 구분을 비운다 */
const purchaseOnly = <T extends { isPurchase: boolean; sourcing: string }>(p: T): T => ({ ...p, sourcing: p.isPurchase ? p.sourcing : "" });
const typeIssue = { path: ["type"], message: "매출처와 매입처 중 하나 이상을 선택하세요." };

export const createPartnerSchema = fields.refine(hasType, typeIssue).transform(purchaseOnly);
export const updatePartnerSchema = fields.extend({ id: z.uuid(), version: z.number().int() }).refine(hasType, typeIssue).transform(purchaseOnly);
export type PartnerInput = z.output<typeof createPartnerSchema>;
export type UpdatePartnerInput = z.output<typeof updatePartnerSchema>;
