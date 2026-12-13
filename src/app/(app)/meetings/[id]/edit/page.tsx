import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { PageHead } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { uuidOrEmpty } from "@/modules/ledger/lib";
import { blankTask, type EditorMeeting } from "@/modules/meeting/lib";
import { MeetingEditor } from "@/modules/meeting/components/editor";
import { getMeeting, listMembers } from "@/modules/meeting/server/queries";

export const metadata: Metadata = { title: "회의록 수정" };

export default async function Page({ params }: PageProps<"/meetings/[id]/edit">) {
  await requirePage("meeting.write");
  const id = uuidOrEmpty((await params).id);
  const [m, members] = await Promise.all([id ? getMeeting(getDb(), id) : null, listMembers(getDb())]);
  if (!m) notFound();
  const initial: EditorMeeting = {
    id: m.id, version: m.version, meetingDate: m.meetingDate, startTime: m.startTime, endTime: m.endTime, kind: m.kind, method: m.method, place: m.place,
    title: m.title, attendees: m.attendees, agenda: m.agenda,
    discussion: m.discussion, decisions: m.decisions, tasks: m.tasks, nextDate: m.nextDate, nextNote: m.nextNote, remark: m.remark,
  };
  return (
    <>
      <PageHead crumb="영업 › 회의록" title="회의록 수정">{m.meetingDate} · {m.kind} · {m.title}</PageHead>
      <MeetingEditor initial={{ ...initial, tasks: initial.tasks.length ? initial.tasks : [blankTask()] }} cancelHref={`/meetings/${m.id}`} members={members.map((x) => x.name)} />
    </>
  );
}
