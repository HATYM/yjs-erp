import type { Metadata } from "next";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { blankMeeting } from "@/modules/meeting/lib";
import { MeetingEditor } from "@/modules/meeting/components/editor";
import { listMembers } from "@/modules/meeting/server/queries";

export const metadata: Metadata = { title: "회의록 작성" };

export default async function Page() {
  const user = await requirePage("meeting.write");
  const members = (await listMembers(getDb())).map((x) => x.name);
  return (
    <>
      <PageHead crumb="영업 › 회의록" title="회의록 작성">회의 종류를 고르고 회의 제목을 입력하세요. 등록하면 전 직원이 함께 봅니다.</PageHead>
      <MeetingEditor initial={blankMeeting(todayKst(), user.name)} cancelHref="/meetings" members={members} />
    </>
  );
}
