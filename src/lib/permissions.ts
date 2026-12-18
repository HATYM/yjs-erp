export const ROLES = ["ADMIN", "ACCOUNTING", "SALES", "VIEWER"] as const;
export type Role = (typeof ROLES)[number];
export const ROLE_LABEL: Record<Role, string> = { ADMIN: "관리자", ACCOUNTING: "경리", SALES: "영업", VIEWER: "조회" };

const ALL: readonly Role[] = ROLES;
const FINANCE: readonly Role[] = ["ADMIN", "ACCOUNTING"];
const ADMIN: readonly Role[] = ["ADMIN"];

/** 권한의 단일 정의. 화면 표시와 서버 검사가 모두 이 표를 쓴다 */
export const PERMISSIONS = {
  "ledger.read": ALL,
  "document.create.SALES": ["ADMIN", "ACCOUNTING", "SALES"],
  "document.create.PURCHASE": FINANCE,
  "document.update": FINANCE,
  "document.delete": FINANCE,
  "payment.write": FINANCE,
  "partner.read": ALL,
  "partner.write": FINANCE,
  "export.read": FINANCE,
  "settings.manage": ADMIN,
  "audit.read": ADMIN,
  "account.self": ALL,
  "vault.manage": FINANCE,
  "delivery.read": ALL,
  "delivery.write": ["ADMIN", "ACCOUNTING", "SALES"],
  "delivery.delete": ADMIN,
  "contact.manage": ["ADMIN", "ACCOUNTING", "SALES"],
  "product.manage": ADMIN,
  "meeting.read": ALL,
  "meeting.write": ["ADMIN", "ACCOUNTING", "SALES"],
  /** 남이 쓴 회의록 삭제. 작성자는 meeting.write 로 자기 것을 지울 수 있다 */
  "meeting.delete": ADMIN,
  "rfq.read": ALL,
  /** 견적요청 작성·수정·메일 발송 */
  "rfq.write": ["ADMIN", "ACCOUNTING", "SALES"],
  /** 남이 만든 견적요청 삭제. 작성자는 rfq.write 로 자기 것을 지울 수 있다 */
  "rfq.delete": ADMIN,
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof PERMISSIONS;
export const can = (role: Role, permission: Permission): boolean =>
  (PERMISSIONS[permission] as readonly Role[]).includes(role);
