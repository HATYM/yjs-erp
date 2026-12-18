import type { Permission } from "@/lib/permissions";

/**
 * 메뉴와 홈 업무 버튼의 단일 정의. 새 모듈은 여기에 한 줄 추가하고 app/(app) 에 라우트를 만든다.
 */
export type ModuleDef = {
  id: string;
  title: string;
  path: string;
  group: string;
  description: string;
  icon: "up" | "down" | "book" | "message" | "file";
  tone: "ar" | "ap" | "neutral";
  permission: Permission;
  ready: boolean;
  /** false 면 메뉴에만 나오고 홈 업무 버튼에는 나오지 않는다 */
  home?: false;
  /** 홈 버튼에 표시할 지표 */
  metric?: "ar" | "ap" | "partners";
};

export const MODULES: readonly ModuleDef[] = [
  { id: "ar", title: "미수채권", path: "/ar", group: "거래처 원장", description: "매출처별 받을 돈, 분할 수금 등록", icon: "up", tone: "ar", permission: "ledger.read", ready: true, metric: "ar" },
  { id: "ap", title: "미지급금", path: "/ap", group: "거래처 원장", description: "매입처별 줄 돈, 분할 지급 등록", icon: "down", tone: "ap", permission: "ledger.read", ready: true, metric: "ap" },
  { id: "receipts", title: "수금 등록", path: "/receipts", group: "거래처 원장", description: "매출처에서 받은 돈을 여러 전표에 나눠 등록", icon: "up", tone: "ar", permission: "payment.write", ready: true, home: false },
  { id: "disbursements", title: "지급 등록", path: "/disbursements", group: "거래처 원장", description: "매입처에 준 돈을 여러 전표에 나눠 등록", icon: "down", tone: "ap", permission: "payment.write", ready: true, home: false },
  { id: "partners", title: "거래처 원장", path: "/partners", group: "거래처 원장", description: "거래처별 일자순 증감과 잔액", icon: "book", tone: "neutral", permission: "partner.read", ready: true, metric: "partners" },
  { id: "rfq", title: "견적요청", path: "/rfq", group: "영업", description: "품목을 붙여 넣고 여러 매입처에 견적요청 메일 발송", icon: "message", tone: "neutral", permission: "rfq.read", ready: true },
  { id: "quotes", title: "견적서", path: "/quotes", group: "영업", description: "견적서 작성·발송, 매출 전표로 전환", icon: "file", tone: "neutral", permission: "ledger.read", ready: false },
  { id: "delivery", title: "납품확인서", path: "/delivery", group: "영업", description: "납품확인서 작성·인쇄·엑셀, 납품 이력 조회", icon: "file", tone: "neutral", permission: "delivery.read", ready: true },
  { id: "meetings", title: "회의록", path: "/meetings", group: "영업", description: "주간·월간·분기·연간·수시 내부 회의 기록과 인쇄", icon: "message", tone: "neutral", permission: "meeting.read", ready: true },
  { id: "vault", title: "사이트 비밀번호", path: "/vault", group: "관리", description: "업무 사이트 계정과 비밀번호", icon: "file", tone: "neutral", permission: "vault.manage", ready: true, home: false },
  { id: "company", title: "자사 정보", path: "/settings/company", group: "설정", description: "상호와 부가세 처리 방식", icon: "file", tone: "neutral", permission: "settings.manage", ready: true, home: false },
  { id: "users", title: "사용자·권한", path: "/settings/users", group: "설정", description: "계정과 권한 관리", icon: "file", tone: "neutral", permission: "settings.manage", ready: true, home: false },
  { id: "audit", title: "감사 로그", path: "/settings/audit", group: "설정", description: "변경 이력 조회", icon: "file", tone: "neutral", permission: "audit.read", ready: true, home: false },
];
