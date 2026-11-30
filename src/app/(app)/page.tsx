import { ModuleButtons } from "@/components/module-buttons";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { formatWon } from "@/lib/money";
import { can } from "@/lib/permissions";
import { DueList, Kpis, RecentFeed } from "@/modules/ledger/components/dashboard";
import { getDashboard } from "@/modules/ledger/server/queries";
import { MODULES } from "@/modules/registry";

export default async function HomePage() {
  const user = await requirePage("ledger.read");
  const today = todayKst();
  const data = await getDashboard(getDb(), today);
  return (
    <>
      <PageHead title="업무 홈">{today.replaceAll("-", ".")} 기준 · 미수채권과 미지급금은 전표 합계(부가세 포함)에서 수금·지급액을 뺀 잔액입니다.</PageHead>
      <Kpis data={data} today={today} />
      <ModuleButtons modules={MODULES.filter((m) => m.home !== false && can(user.role, m.permission))}
        metrics={{ ar: `${formatWon(data.ar.balance)}원`, ap: `${formatWon(data.ap.balance)}원`, partners: `${data.partnerCount}개 거래처` }} />
      <div className="grid grid-cols-2 gap-[18px] max-[900px]:grid-cols-1">
        <RecentFeed rows={data.feed} />
        <DueList rows={data.due} total={data.dueTotal} />
      </div>
    </>
  );
}
