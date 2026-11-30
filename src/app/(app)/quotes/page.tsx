import { ComingSoon } from "@/components/coming-soon";
import { requirePage } from "@/lib/auth/session";

export default async function Page() {
  await requirePage("ledger.read");
  return <ComingSoon crumb="영업" title="견적서" text="거래처 원장과 같은 거래처·품목 데이터를 쓰도록 설계합니다." items={["견적번호 Q-YYMM-### 와 유효기간", "품목별 매입가·판매가·마진율", "공급가·부가세·합계", "결제 조건 (선금·잔금 비율)", "매출 전표 전환"]} />;
}
