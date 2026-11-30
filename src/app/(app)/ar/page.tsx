import { ComingSoon } from "@/components/coming-soon";
import { requirePage } from "@/lib/auth/session";

export default async function Page() {
  await requirePage("ledger.read");
  return <ComingSoon crumb="거래처 원장" title="미수채권" text="전표 목록과 수금 등록은 Phase 3에서 만듭니다." />;
}
