import { z } from "zod";
import { isDateString } from "@/lib/clock";
import { MAX_AMOUNT, parseWon } from "@/lib/money";
import { isTaxInvoiceNo, normalizeTaxInvoiceNo } from "../lib/calc";

const date = z.string().refine(isDateString, "날짜를 YYYY-MM-DD 형식으로 입력하세요.");
const won = (min: bigint) => z.string().transform((text, ctx) => {
  const value = parseWon(text);
  if (value === null || value < min || value > MAX_AMOUNT) {
    ctx.addIssue({ code: "custom", message: `금액은 ${min}원 이상의 정수로 입력하세요.` });
    return z.NEVER;
  }
  return value;
});

const documentFields = z.object({
  partnerId: z.uuid("거래처를 선택하세요."),
  docDate: date,
  dueDate: date,
  taxType: z.enum(["TAXABLE", "EXEMPT", "ZERO"]).default("TAXABLE"),
  /** 매입 세금계산서와 맞출 때만 입력 */
  vatOverride: won(0n).optional(),
  memo: z.string().trim().max(500).default(""),
  /** 전자세금계산서 승인번호(선택). 하이픈은 지우고 숫자 24자리만 받는다 */
  taxInvoiceNo: z.string().max(40).default("").transform(normalizeTaxInvoiceNo)
    .refine(isTaxInvoiceNo, "승인번호는 숫자 24자리입니다(예: 20261205-41000000-12345678). 국세청 홈택스의 승인번호를 확인하세요."),
  lines: z.array(z.object({
    itemName: z.string().trim().min(1, "품목명을 입력하세요.").max(200),
    spec: z.string().trim().max(500).default(""),
    quantity: z.number().int("수량은 정수로 입력하세요.").min(1, "수량은 1 이상이어야 합니다.").max(1_000_000),
    unitPrice: won(1n),
  })).min(1, "품목을 한 줄 이상 입력하세요.").max(200),
});
const isDueValid = (d: { docDate: string; dueDate: string }) => d.dueDate >= d.docDate;
const dueIssue = { path: ["dueDate"], message: "만기는 전표일과 같거나 이후여야 합니다." };

export const documentSchema = documentFields.extend({
  kind: z.enum(["SALES", "PURCHASE"]),
  idempotencyKey: z.uuid().optional(),
}).refine(isDueValid, dueIssue);

export const updateDocumentSchema = documentFields.extend({
  id: z.uuid(),
  /** 수정 화면을 열었을 때의 버전. 그사이 다른 사람이 고쳤으면 거부한다 */
  version: z.number().int(),
}).refine(isDueValid, dueIssue);

export const deleteDocumentSchema = z.object({ id: z.uuid(), version: z.number().int() });
export const paymentMemoSchema = z.object({ paymentId: z.uuid(), memo: z.string().trim().max(500) });

export const paymentSchema = z.object({
  documentId: z.uuid(),
  payDate: date,
  amount: won(1n),
  method: z.enum(["TRANSFER", "NOTE", "CARD", "CASH", "OFFSET"]),
  memo: z.string().trim().max(500).default(""),
  /** 폼을 열 때 만든 값. 두 번 눌러도 한 건만 등록된다 */
  idempotencyKey: z.uuid(),
});

export const cancelPaymentSchema = z.object({
  paymentId: z.uuid(),
  reason: z.string().trim().min(1, "취소 사유를 입력하세요.").max(500),
});

export type DocumentInput = z.output<typeof documentSchema>;
export type UpdateDocumentInput = z.output<typeof updateDocumentSchema>;
export type DeleteDocumentInput = z.output<typeof deleteDocumentSchema>;
export type PaymentMemoInput = z.output<typeof paymentMemoSchema>;
export type PaymentInput = z.output<typeof paymentSchema>;
export type CancelPaymentInput = z.output<typeof cancelPaymentSchema>;

/** 수금 등록·지급 등록 메뉴: 거래처 한 곳의 결제 한 건을 여러 전표에 나눠 등록한다 */
export const partnerPaymentSchema = z.object({
  kind: z.enum(["SALES", "PURCHASE"]),
  partnerId: z.uuid("거래처를 선택하세요."),
  payDate: date,
  method: z.enum(["TRANSFER", "NOTE", "CARD", "CASH", "OFFSET"]),
  memo: z.string().trim().max(500).default(""),
  idempotencyKey: z.uuid(),
  allocations: z.array(z.object({ documentId: z.uuid(), amount: won(0n) })).min(1, "전표를 한 건 이상 선택하세요.").max(500),
}).refine((p) => new Set(p.allocations.map((a) => a.documentId)).size === p.allocations.length, { path: ["allocations"], message: "같은 전표가 두 번 들어 있습니다. 화면을 새로 고치세요." });
/** 등록한 수금·지급 고치기: 기존 결제를 취소하고 새 결제로 바꾼다(결제 행은 바꿀 수 없다) */
export const replacePaymentSchema = z.object({
  paymentId: z.uuid(),
  payDate: date,
  method: z.enum(["TRANSFER", "NOTE", "CARD", "CASH", "OFFSET"]),
  memo: z.string().trim().max(500).default(""),
  reason: z.string().trim().min(1, "수정 사유를 입력하세요.").max(300),
  idempotencyKey: z.uuid(),
  allocations: z.array(z.object({ documentId: z.uuid(), amount: won(0n) })).min(1).max(500),
}).refine((p) => new Set(p.allocations.map((a) => a.documentId)).size === p.allocations.length, { path: ["allocations"], message: "같은 전표가 두 번 들어 있습니다. 화면을 새로 고치세요." });
export type ReplacePaymentInput = z.output<typeof replacePaymentSchema>;
/** 엑셀 일괄 등록. 파일은 base64(원본 600KB 이하). commit=false 면 미리보기만 한다 */
export const MAX_IMPORT_BYTES = 600 * 1024;
export const importSchema = z.object({
  type: z.enum(["documents", "payments"]),
  kind: z.enum(["SALES", "PURCHASE"]),
  name: z.string().trim().max(200).default(""),
  file: z.string().min(1, "파일을 고르세요.").max(Math.ceil(MAX_IMPORT_BYTES / 3) * 4, "파일이 너무 큽니다(600KB까지). 나눠서 올리세요.").regex(/^[A-Za-z0-9+/]+=*$/, "파일을 읽지 못했습니다. 다시 고르세요."),
  commit: z.boolean().default(false),
  idempotencyKey: z.uuid(),
});
export type ImportInput = z.output<typeof importSchema>;
export type PartnerPaymentInput = z.output<typeof partnerPaymentSchema>;
