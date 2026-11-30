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
  /** 홈 버튼에 표시할 지표 */
  metric?: "ar" | "ap" | "partners";
};

export const MODULES: readonly ModuleDef[] = [
  { id: "ar", title: "미수채권", path: "/ar", group: "거래처 원장", description: "매출처별 받을 돈, 분할 수금 등록", icon: "up", tone: "ar", permission: "ledger.read", ready: false, metric: "ar" },
  { id: "ap", title: "미지급금", path: "/ap", group: "거래처 원장", description: "매입처별 줄 돈, 분할 지급 등록", icon: "down", tone: "ap", permission: "ledger.read", ready: false, metric: "ap" },
  { id: "partners", title: "거래처 원장", path: "/partners", group: "거래처 원장", description: "거래처별 일자순 증감과 잔액", icon: "book", tone: "neutral", permission: "partner.read", ready: false, metric: "partners" },
  { id: "rfq", title: "견적요청", path: "/rfq", group: "영업", description: "고객 요청 접수와 매입처 견적 의뢰", icon: "message", tone: "neutral", permission: "ledger.read", ready: false },
  { id: "quotes", title: "견적서", path: "/quotes", group: "영업", description: "견적서 작성·발송, 매출 전표로 전환", icon: "file", tone: "neutral", permission: "ledger.read", ready: false },
];
