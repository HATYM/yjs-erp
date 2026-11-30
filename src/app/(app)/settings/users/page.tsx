import type { Metadata } from "next";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { Users } from "@/modules/settings/components/users";
import { listUsers } from "@/modules/settings/server/admin";

export const metadata: Metadata = { title: "사용자·권한" };

export default async function Page() {
  const user = await requirePage("settings.manage");
  return (
    <>
      <PageHead crumb="설정" title="사용자·권한">관리자: 전체 · 경리: 전표와 결제, 엑셀 · 영업: 매출 전표 등록과 조회 · 조회: 보기만</PageHead>
      <Users users={await listUsers(getDb())} selfId={user.id} />
    </>
  );
}
