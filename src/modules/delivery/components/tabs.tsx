import Link from "next/link";
import { cn } from "@/lib/utils";

/** 원본의 상단 탭: 납품확인서 입력 / 납품 이력 조회 / 거래처 관리(작성자) / 품목 관리(관리자) */
export function DeliveryTabs({ active, canWrite, canManage }: { active: "create" | "history" | "contacts" | "products"; canWrite: boolean; canManage: boolean }) {
  const tabs = [
    canWrite && (["create", "납품확인서 입력", "/delivery"] as const),
    ["history", "납품 이력 조회", "/delivery/history"] as const,
    canWrite && (["contacts", "거래처 관리", "/delivery/contacts"] as const),
    canManage && (["products", "품목 관리", "/delivery/products"] as const),
  ].filter((t) => !!t);
  return (
    <nav aria-label="납품확인서 메뉴" className="flex flex-wrap gap-1.5 print:hidden">
      {tabs.map(([k, text, href]) => (
        <Link key={k} href={href} aria-current={active === k ? "page" : undefined}
          className={cn("rounded-md border px-3.5 py-2 text-[13px] font-medium", active === k ? "border-brand bg-brand text-on-brand" : "border-line bg-surface text-ink hover:bg-sunk")}>{text}</Link>
      ))}
    </nav>
  );
}
