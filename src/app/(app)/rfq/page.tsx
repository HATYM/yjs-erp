import { ComingSoon } from "@/components/coming-soon";
import { requirePage } from "@/lib/auth/session";

export default async function Page() {
  await requirePage("ledger.read");
  return <ComingSoon crumb="영업" title="견적요청" text="거래처 원장과 같은 거래처·품목 데이터를 쓰도록 설계합니다." items={["요청 거래처·담당자", "요청 품목·사양·수량", "회신 기한", "매입처 견적 의뢰와 회신가 비교", "공공조달 여부 (G2B 공고번호)"]} />;
}
