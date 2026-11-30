import { z } from "zod";
import { isDateString } from "@/lib/clock";
import { MAX_AMOUNT, parseWon } from "@/lib/money";

const date = z.string().refine(isDateString, "날짜를 YYYY-MM-DD 형식으로 입력하세요.");
const won = (min: bigint) => z.string().transform((text, ctx) => {
  const value = parseWon(text);
  if (value === null || value < min || value > MAX_AMOUNT) {
    ctx.addIssue({ code: "custom", message: `금액은 ${min}원 이상의 정수로 입력하세요.` });
    return z.NEVER;
  }
  return value;
});

export const documentSchema = z.object({
  kind: z.enum(["SALES", "PURCHASE"]),
  partnerId: z.uuid("거래처를 선택하세요."),
  docDate: date,
  dueDate: date,
  taxType: z.enum(["TAXABLE", "EXEMPT", "ZERO"]).default("TAXABLE"),
  /** 매입 세금계산서와 맞출 때만 입력 */
  vatOverride: won(0n).optional(),
  memo: z.string().trim().max(500).default(""),
  lines: z.array(z.object({
    itemName: z.string().trim().min(1, "품목명을 입력하세요.").max(200),
    spec: z.string().trim().max(500).default(""),
    quantity: z.number().int("수량은 정수로 입력하세요.").min(1, "수량은 1 이상이어야 합니다.").max(1_000_000),
    unitPrice: won(1n),
  })).min(1, "품목을 한 줄 이상 입력하세요.").max(200),
}).refine((d) => d.dueDate >= d.docDate, { path: ["dueDate"], message: "만기는 전표일과 같거나 이후여야 합니다." });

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
export type PaymentInput = z.output<typeof paymentSchema>;
export type CancelPaymentInput = z.output<typeof cancelPaymentSchema>;
