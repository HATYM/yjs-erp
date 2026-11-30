export type DocKind = "SALES" | "PURCHASE";
export type TaxType = "TAXABLE" | "EXEMPT" | "ZERO";
export type VatRounding = "FLOOR" | "ROUND";
export type DocStatus = "DONE" | "OVERDUE" | "PARTIAL" | "OPEN";
export type LineInput = { quantity: number; unitPrice: bigint };
