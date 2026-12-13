import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { meetingFileName } from "@/modules/meeting/lib";
import { DeleteMeeting } from "@/modules/meeting/components/delete-meeting";
import { PrintButton, PrintCopy } from "@/modules/meeting/components/print";
import { MeetingSheet, type SheetData } from "@/modules/meeting/components/sheet";
import { getMeeting } from "@/modules/meeting/server/queries";

const stamp = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "short" }).format(d);

export async function generateMetadata({ params }: PageProps<"/meetings/[id]">): Promise<Metadata> {
  const id = uuidOrEmpty((await params).id);
  const m = id ? await getMeeting(getDb(), id) : null;
  // 인쇄 창에서 'PDF로 저장' 할 때 파일 이름이 된다
  return { title: m ? meetingFileName(m.meetingDate, m.kind, m.title) : "회의록" };
}

/** 회의록 보기. ?print=1 이면 바로 인쇄, ?saved=1 이면 저장 알림 */
export default async function Page({ params, searchParams }: PageProps<"/meetings/[id]">) {
  const user = await requirePage("meeting.read");
  const id = uuidOrEmpty((await params).id);
  const p = await searchParams;
  const m = id ? await getMeeting(getDb(), id) : null;
  if (!m) notFound();
  const canWrite = can(user.role, "meeting.write");
  const canDelete = canWrite && (can(user.role, "meeting.delete") || m.createdBy === user.id);
  const d: SheetData = { ...m, createdAt: stamp(m.createdAt), updatedAt: stamp(m.updatedAt), edited: m.version > 1 };
  const today = todayKst();
  return (
    <>
      <PageHead sticky crumb="영업 › 회의록" title="회의록 보기" action={
        <div className="flex flex-wrap items-center gap-1.5 print:hidden">
          <PrintButton />
          {canWrite && <Button asChild><Link href={`/meetings/${m.id}/edit`}>수정</Link></Button>}
          {canDelete && <DeleteMeeting id={m.id} label={`${m.meetingDate} ${m.kind} ${m.title}`} done="/meetings" />}
          <Button asChild><Link href="/meetings">목록</Link></Button>
        </div>}>
        A4 세로로 인쇄됩니다. 인쇄 창에서 &apos;PDF로 저장&apos;을 고르면 파일로 남길 수 있습니다.
      </PageHead>
      {one(p.saved) === "1" && <p role="status" className="rounded-lg border border-ok bg-ok-tint px-[18px] py-3 text-ok print:hidden">회의록을 저장했습니다.</p>}
      <div className="rounded-lg border border-line bg-white p-[14mm] shadow-sm max-[760px]:p-4">
        <MeetingSheet d={d} today={today} />
      </div>
      <PrintCopy autoPrint={one(p.print) === "1"}><MeetingSheet d={d} today={today} /></PrintCopy>
    </>
  );
}
