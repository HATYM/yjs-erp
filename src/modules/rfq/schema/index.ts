import { z } from "zod";
import { isDateString } from "@/lib/clock";
import { MAX_LINES, MAX_VENDORS, parseQuantity, normalizeCondition } from "../lib";

const str = (max: number) => z.string().trim().max(max, `${max}자 이하로 입력하세요.`).default("");

export const lineSchema = z.object({
  condition: str(40).transform(normalizeCondition),
  pn: str(100),
  pn2: str(100),
  itemName: str(300),
  quantity: z.string().transform((v, ctx) => {
    const n = parseQuantity(v);
    if (n !== null) return n;
    ctx.addIssue({ code: "custom", message: "수량은 1 이상의 정수로 입력하세요." });
    return z.NEVER;
  }),
  note: str(300),
}).refine((l) => l.itemName || l.pn, { path: ["itemName"], message: "제품명이나 P/N 중 하나는 입력하세요." });

const fields = {
  title: z.string().trim().min(1, "요청 제목을 입력하세요.").max(200, "200자 이하로 입력하세요.")
    .refine((t) => !t.includes("OOO"), "제목의 OOO 를 제조사·대표 항목으로 바꾸세요. 예: 제조사_HPE 900GB SAS HDD"),
  customerId: z.union([z.literal(""), z.uuid()]).default("").transform((v) => v || null),
  dueDate: z.string().trim().refine((v) => v === "" || isDateString(v), "회신 기한을 2026-12-24 처럼 입력하세요.").default(""),
  note: str(2000),
  lines: z.array(lineSchema).min(1, "품목을 한 줄 이상 입력하세요.").max(MAX_LINES, `품목은 ${MAX_LINES}줄까지 입력할 수 있습니다.`),
};
export const createRfqSchema = z.object(fields);
export const updateRfqSchema = z.object({ ...fields, id: z.uuid(), version: z.number().int().min(1) });
export const rfqIdSchema = z.object({ id: z.uuid() });
export const sendRfqSchema = z.object({
  id: z.uuid(),
  vendorIds: z.array(z.uuid()).min(1, "보낼 업체를 한 곳 이상 고르세요.").max(MAX_VENDORS, `한 번에 ${MAX_VENDORS}곳까지 보낼 수 있습니다.`)
    .transform((ids) => [...new Set(ids)]),
});
export type RfqInput = z.output<typeof createRfqSchema>;
export type UpdateRfqInput = z.output<typeof updateRfqSchema>;
export type SendRfqInput = z.output<typeof sendRfqSchema>;

// ── 견적 업체 ─────────────────────────────────────
const vendorFields = {
  sourcing: z.enum(["국내", "해외"], { error: "구분은 국내 또는 해외로 고르세요." }),
  name: z.string().trim().min(1, "업체명을 입력하세요.").max(100, "100자 이하로 입력하세요."),
  contact: str(50),
  title: str(30),
  email: z.string().trim().toLowerCase().pipe(z.email("이메일 형식이 맞지 않습니다. 예: name@company.co.kr").max(200)),
};
export const vendorSchema = z.object(vendorFields);
/** 엑셀에서 붙여 넣은 여러 업체(화면에서 parsePastedVendors 로 나눈 것) */
export const addVendorsSchema = z.object({ vendors: z.array(vendorSchema).min(1, "추가할 업체가 없습니다.").max(500, "한 번에 500곳까지 추가할 수 있습니다.") });
export const updateVendorSchema = z.object({ ...vendorFields, id: z.uuid(), isActive: z.boolean() });
export const vendorIdSchema = z.object({ id: z.uuid() });
export type VendorData = z.output<typeof vendorSchema>;
export type UpdateVendorInput = z.output<typeof updateVendorSchema>;
