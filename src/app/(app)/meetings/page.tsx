import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { KINDS, meetingHref, PAGE_SIZE, parseMeetingFilter, timeRange } from "@/modules/meeting/lib";
import { DeleteMeeting } from "@/modules/meeting/components/delete-meeting";
import { listMeetings } from "@/modules/meeting/server/queries";

export const metadata: Metadata = { title: "회의록" };

const th = "sticky top-0 z-[1] border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2 align-middle [overflow-wrap:anywhere]";
const ctl = "rounded-sm border border-line bg-surface px-2 py-1.5 text-[12.5px]";
const act = "inline-flex items-center rounded-md border border-line bg-surface px-2 py-1 text-[12px] hover:bg-sunk";

export default async function Page({ searchParams }: PageProps<"/meetings">) {
  const user = await requirePage("meeting.read");
  const f = parseMeetingFilter(await searchParams);
  const list = await listMeetings(getDb(), f);
  const canWrite = can(user.role, "meeting.write");
  const deleteAny = can(user.role, "meeting.delete");
  const start = (list.page - 1) * PAGE_SIZE;
  const pageNums = Array.from({ length: Math.min(5, list.pages) }, (_, i) => Math.max(1, Math.min(list.page - 2, list.pages - 4)) + i);
  const go = (page: number, label: string) => (page < 1 || page > list.pages
    ? <span key={label} className={cn(act, "opacity-40")}>{label}</span>
    : <Link key={label} className={cn(act, page === list.page && label === String(page) && "border-brand bg-brand text-on-brand")} href={meetingHref(f, { page })}>{label}</Link>);
  return (
    <>
      <PageHead sticky crumb="영업" title="회의록" action={canWrite && <div className="flex gap-1.5"><Button asChild><Link href="/meetings/members">참석자 목록</Link></Button><Button asChild variant="primary"><Link href="/meetings/new">+ 회의록 작성</Link></Button></div>}>
        주간·월간·분기·연간·수시 내부 회의의 내용·결정 사항·할 일을 기록합니다. 전 직원이 함께 보고, 상세 화면에서 A4로 인쇄합니다.
      </PageHead>
      <Panel title="조회 조건">
        <Form action="/meetings" className="flex flex-wrap items-end gap-2 px-[18px] py-3 text-[12.5px]">
          <label className="flex items-center gap-1">시작일<input type="date" name="from" defaultValue={f.from} className={ctl} /></label>
          <label className="flex items-center gap-1">종료일<input type="date" name="to" defaultValue={f.to} className={ctl} /></label>
          <label className="flex items-center gap-1">회의 종류<select name="kind" defaultValue={f.kind} className={ctl}><option value="">전체</option>{KINDS.map((k) => <option key={k}>{k}</option>)}</select></label>
          <input name="q" aria-label="검색어" defaultValue={f.q} placeholder="제목·안건·논의 내용·결정 사항·참석자·할 일 검색" className={cn(ctl, "min-w-[240px] flex-1")} />
          <label className="flex items-center gap-1"><input type="checkbox" name="open" value="1" defaultChecked={f.open} />미완료 할 일 있음</label>
          <Button type="submit" size="sm" variant="primary">조회</Button>
          <Button asChild size="sm"><Link href="/meetings">초기화</Link></Button>
        </Form>
      </Panel>
      <Panel title="회의록 목록" action={
        <div className="flex flex-wrap items-center gap-1.5">
          <span role="status" className="text-xs text-muted" data-testid="count">전체 {list.count}건 중 {list.count ? start + 1 : 0}–{Math.min(start + PAGE_SIZE, list.count)}</span>
          {go(1, "«")}{go(list.page - 1, "‹")}{pageNums.map((n) => go(n, String(n)))}{go(list.page + 1, "›")}{go(list.pages, "»")}
        </div>}>
        <div className="overflow-auto">
          <table className="w-full min-w-[980px] text-[12.5px]" data-testid="meetings">
            <thead><tr>{["회의일자", "종류", "제목", "방식", "참석자", "할 일", "작성자", ""].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
            <tbody>
              {list.rows.length === 0 && <tr><td colSpan={8} className="p-7 text-center text-muted">조회된 회의록이 없습니다.{canWrite && " 오른쪽 위 '+ 회의록 작성'으로 등록하세요."}</td></tr>}
              {list.rows.map((r) => {
                const label = `${r.meetingDate} ${r.kind} ${r.title}`;
                return (
                  <tr key={r.id} className="hover:bg-sunk">
                    <td className={cn(td, "num whitespace-nowrap")}>{r.meetingDate}<span className="block text-[11px] text-muted">{timeRange(r.startTime, r.endTime)}</span></td>
                    <td className={cn(td, "whitespace-nowrap")}>{r.kind}</td>
                    <td className={cn(td, "min-w-[200px] font-medium")}><Link className="hover:underline" href={`/meetings/${r.id}`}>{r.title}</Link></td>
                    <td className={cn(td, "whitespace-nowrap")}>{r.method}</td>
                    <td className={cn(td, "max-w-[260px] text-[12px]")}>{r.attendees}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      {r.taskTotal === 0 ? <span className="text-muted">—</span>
                        : r.taskOpen ? <span className="font-medium text-danger">미완료 {r.taskOpen}/{r.taskTotal}</span>
                          : <span className="text-ok">완료 {r.taskTotal}</span>}
                    </td>
                    <td className={cn(td, "whitespace-nowrap")}>{r.creatorName}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      <div className="flex items-center gap-1">
                        <Link className={act} href={`/meetings/${r.id}`}>보기</Link>
                        <Link className={act} href={`/meetings/${r.id}?print=1`}>인쇄</Link>
                        {canWrite && <Link className={act} href={`/meetings/${r.id}/edit`} aria-label={`${label} 수정`}>수정</Link>}
                        {canWrite && (deleteAny || r.createdBy === user.id) && <DeleteMeeting id={r.id} label={label} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
