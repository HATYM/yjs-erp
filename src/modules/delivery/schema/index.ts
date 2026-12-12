import { z } from "zod";
import { isDateString } from "@/lib/clock";
import { formatPhone, MAX_LINES, PHONE_RE } from "../lib";

const str = (max = 2000) => z.string().trim().max(max, `${max}자 이하로 입력하세요.`);
const required = (label: string, max = 2000) => str(max).min(1, `${label}을(를) 입력하세요.`);

export const lineSchema = z.object({
  pn: str(200).default(""),
  description: str().default(""),
  remark: str(200).default(""),
  quantity: z.coerce.number({ error: "수량은 숫자로 입력하세요." }).int("수량은 정수로 입력하세요.").min(1, "수량은 1 이상으로 입력하세요.").max(1_000_000),
}).refine((l) => l.pn || l.description, { message: "SKU 또는 Description 을 입력하세요.", path: ["pn"] });

export const noteFields = {
  noteDate: z.string().refine(isDateString, "납품일자를 2026-12-11 처럼 입력하세요."),
  companyMode: z.enum(["default", "manual"]).default("default"),
  senderCompany: required("보내는 회사명", 200),
  senderAddress: required("회사 주소", 500),
  senderName: required("담당자", 100),
  senderPhone: str(50).default(""),
  method: required("배송 방법", 50),
  boxCount: z.coerce.number({ error: "BOX 수량은 숫자로 입력하세요." }).int("BOX 수량은 정수로 입력하세요.").min(1, "BOX 수량은 1 이상으로 입력하세요.").max(100_000),
  destAddress: str(500).default(""),
  receiverCompany: required("받는 회사명", 200),
  receiverName: str(100).default(""),
  receiverTitle: str(100).default(""),
  receiverPhone: str(50).default(""),
  cutLine: z.boolean().default(true),
  paperSize: z.enum(["A4", "A5"]).default("A4"),
  caution: z.boolean().default(true),
  lines: z.array(lineSchema).min(1, "제품을 한 줄 이상 입력하세요.").max(MAX_LINES, `제품은 ${MAX_LINES}줄까지 입력할 수 있습니다.`),
};
export const createNoteSchema = z.object(noteFields);
export const updateNoteSchema = z.object({ ...noteFields, id: z.uuid(), version: z.number().int().min(1) });
export const noteIdSchema = z.object({ id: z.uuid() });
export type NoteInput = z.output<typeof createNoteSchema>;
export type UpdateNoteInput = z.output<typeof updateNoteSchema>;

export const productSchema = z.object({ pn: required("P/N", 200), description: required("Description") });
export const updateProductSchema = productSchema.extend({ id: z.uuid() });
export const deleteProductsSchema = z.object({ ids: z.array(z.uuid()).min(1, "삭제할 품목을 고르세요.").max(500) });
export const MAX_PRODUCT_UPLOAD = 2 * 1024 * 1024;
export const uploadProductsSchema = z.object({
  name: z.string().trim().max(200).default(""),
  file: z.string().min(1, "파일을 고르세요.").max(Math.ceil(MAX_PRODUCT_UPLOAD / 3) * 4, "파일이 너무 큽니다(2MB까지).").regex(/^[A-Za-z0-9+/]+=*$/, "파일을 읽지 못했습니다. 다시 고르세요."),
});
export type ProductInput = z.output<typeof productSchema>;

const phone = str(50).regex(/^[0-9+\-() .]*$/, "연락처는 숫자와 - ( ) + 만 입력하세요.").default("");
/** 거래처 연락처: 숫자만 써도 하이픈을 붙여 010-1234-5678 꼴로 저장 */
const contactPhone = z.string().transform(formatPhone).pipe(z.string().regex(PHONE_RE, "연락처를 010-1234-5678 처럼 입력하세요(숫자만 입력해도 됩니다)."));
export const contactSchema = z.object({
  company: required("회사명", 200), address: required("주소", 500), name: required("담당자", 100), title: required("직함", 100), phone: contactPhone,
});
export const updateContactSchema = contactSchema.extend({ id: z.uuid() });
export const deleteContactsSchema = z.object({ ids: z.array(z.uuid()).min(1, "삭제할 거래처를 고르세요.").max(500) });
export type ContactInput = z.output<typeof contactSchema>;

export const senderSchema = z.object({
  name: required("담당자 이름", 100), phone,
  sortOrder: z.coerce.number({ error: "순서는 숫자로 입력하세요." }).int("순서는 정수로 입력하세요.").min(0).max(9999).default(0),
});
export const updateSenderSchema = senderSchema.extend({ id: z.uuid() });
export const senderIdSchema = z.object({ id: z.uuid() });
export type SenderInput = z.output<typeof senderSchema>;
