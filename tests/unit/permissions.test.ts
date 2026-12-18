import { expect, test } from "vitest";
import { can, PERMISSIONS, ROLES, type Permission } from "@/lib/permissions";

// 요구사항의 권한 표. 열 순서: ADMIN, ACCOUNTING, SALES, VIEWER
const MATRIX: Record<Permission, string> = {
  "ledger.read": "1111", "document.create.SALES": "1110", "document.create.PURCHASE": "1100", "document.update": "1100",
  "document.delete": "1100", "payment.write": "1100", "partner.read": "1111", "partner.write": "1100",
  "export.read": "1100", "settings.manage": "1000", "audit.read": "1000", "account.self": "1111", "vault.manage": "1100",
  "delivery.read": "1111", "delivery.write": "1110", "delivery.delete": "1000", "product.manage": "1000", "contact.manage": "1110",
  "meeting.read": "1111", "meeting.write": "1110", "meeting.delete": "1000", "rfq.read": "1111", "rfq.write": "1110", "rfq.delete": "1000",
};
test.each(Object.keys(PERMISSIONS) as Permission[])("%s", (p) =>
  expect(ROLES.map((r) => (can(r, p) ? "1" : "0")).join("")).toBe(MATRIX[p]));
