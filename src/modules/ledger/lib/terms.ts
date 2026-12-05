import type { DocKind, DocStatus } from "./types";

export const TERMS = {
  SALES: { path: "/ar", entry: "/receipts", tone: "ar", title: "미수채권", doc: "매출", pay: "수금", party: "매출처" },
  PURCHASE: { path: "/ap", entry: "/disbursements", tone: "ap", title: "미지급금", doc: "매입", pay: "지급", party: "매입처" },
} as const satisfies Record<DocKind, Record<string, string>>;

export const STATUS_LABEL: Record<DocStatus, string> = {
  DONE: "완료", OVERDUE: "연체", PARTIAL: "부분", OPEN: "미결",
};

export const METHOD_LABEL = { TRANSFER: "계좌이체", NOTE: "전자어음", CARD: "카드", CASH: "현금", OFFSET: "상계" } as const;
export const TAX_LABEL = { TAXABLE: "과세", EXEMPT: "면세", ZERO: "영세율" } as const;
