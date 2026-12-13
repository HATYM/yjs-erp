import type { Metadata } from "next";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { AddMembers, MemberTable } from "@/modules/meeting/components/members-admin";
import { listMembers } from "@/modules/meeting/server/queries";

export const metadata: Metadata = { title: "회의록 참석자 목록" };

export default async function Page() {
  await requirePage("meeting.write");
  const rows = await listMembers(getDb());
  return (
    <>
      <PageHead crumb="영업 › 회의록" title="참석자 목록" action={<Button asChild><Link href="/meetings">회의록 목록</Link></Button>}>
        회의록 작성 화면의 참석자 체크박스에 나오는 이름입니다. 순서가 작은 이름이 앞에 나옵니다. 목록에서 지워도 지난 회의록은 그대로입니다.
      </PageHead>
      <Panel title="참석자 추가"><AddMembers /></Panel>
      <Panel title="참석자" action={<span className="text-xs text-muted">{rows.length}명</span>}><MemberTable rows={rows} /></Panel>
    </>
  );
}
