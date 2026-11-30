import { ComingSoon } from "@/components/coming-soon";
import { requirePage } from "@/lib/auth/session";

export default async function Page() {
  await requirePage("partner.read");
  return <ComingSoon crumb="거래처 원장" title="거래처 원장" text="거래처 관리와 원장은 Phase 4에서 만듭니다." />;
}
