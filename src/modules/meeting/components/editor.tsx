"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { useAction } from "@/lib/use-action";
import { cn } from "@/lib/utils";
import { blankTask, filledTasks, hasAttendee, KINDS, MAX_TASKS, METHODS, toggleAttendees, type EditorMeeting, type EditorTask } from "../lib";
import { createMeetingAction, updateMeetingAction } from "../server/actions";

const ctl = "w-full rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13.5px] text-ink aria-invalid:border-danger";
const lbl = "text-xs font-medium text-muted";

function Row({ label, error, children, className }: { label: string; error?: string; children: (id: string) => React.ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={cn("flex flex-col gap-1", className)}>
      <label htmlFor={id} className={lbl}>{label}</label>
      {children(id)}
      {error && <p className="text-[12.5px] text-danger">{error}</p>}
    </div>
  );
}

/** 회의록 작성·수정 폼 */
export function MeetingEditor({ initial, cancelHref, members }: { initial: EditorMeeting; cancelHref: string; members: string[] }) {
  const router = useRouter();
  const [m, setM] = useState(initial);
  const editing = !!initial.id;
  const { busy, error, fields, run } = useAction(editing ? updateMeetingAction : createMeetingAction, (r) => router.push(`/meetings/${r.id}?saved=1`));
  const set = <K extends keyof EditorMeeting>(k: K, v: EditorMeeting[K]) => setM((p) => ({ ...p, [k]: v }));
  const setTask = (i: number, patch: Partial<EditorTask>) => setM((p) => ({ ...p, tasks: p.tasks.map((t, j) => (j === i ? { ...t, ...patch } : t)) }));
  const err = (k: string) => fields[k];

  function submit(e: React.FormEvent) {
    e.preventDefault();
    void run({ ...m, tasks: filledTasks(m.tasks) });
  }

  return (
    <form onSubmit={submit} aria-label="회의록 입력" className="flex flex-col gap-[18px]" noValidate>
      {error && <p role="alert" className="rounded-lg border border-danger bg-danger-tint px-[18px] py-3 text-danger">{error.message}</p>}
      <section className="grid grid-cols-4 gap-3 rounded-lg border border-line bg-surface p-[18px] max-[760px]:grid-cols-2">
        <h2 className="col-span-full text-[15px] font-bold">기본 정보</h2>
        <Row label="회의일자" error={err("meetingDate")}>{(id) => <input id={id} type="date" className={ctl} value={m.meetingDate} aria-invalid={!!err("meetingDate")} onChange={(e) => set("meetingDate", e.target.value)} />}</Row>
        <Row label="시작 시각" error={err("startTime")}>{(id) => <input id={id} type="time" className={ctl} value={m.startTime} aria-invalid={!!err("startTime")} onChange={(e) => set("startTime", e.target.value)} />}</Row>
        <Row label="종료 시각" error={err("endTime")}>{(id) => <input id={id} type="time" className={ctl} value={m.endTime} aria-invalid={!!err("endTime")} onChange={(e) => set("endTime", e.target.value)} />}</Row>
        <fieldset className="flex flex-col gap-1">
          <legend className={cn(lbl, "mb-1")}>방식</legend>
          <div className="flex gap-3 py-1.5 text-[13.5px]">
            {METHODS.map((v) => <label key={v} className="flex items-center gap-1"><input type="radio" name="method" checked={m.method === v} onChange={() => set("method", v)} />{v}</label>)}
          </div>
        </fieldset>
        <fieldset className="col-span-2 flex flex-col gap-1">
          <legend className={cn(lbl, "mb-1")}>회의 종류</legend>
          <div className="flex flex-wrap gap-3 py-1.5 text-[13.5px]">
            {KINDS.map((v) => <label key={v} className="flex items-center gap-1"><input type="radio" name="kind" checked={m.kind === v} onChange={() => set("kind", v)} />{v}</label>)}
          </div>
          {err("kind") && <p className="text-[12.5px] text-danger">{err("kind")}</p>}
        </fieldset>
        <Row label="장소" error={err("place")} className="col-span-2">{(id) => <input id={id} className={ctl} value={m.place} placeholder={m.method === "대면" ? "본사 회의실 등" : "Teams, Zoom, 전화 등"} onChange={(e) => set("place", e.target.value)} />}</Row>
        <Row label="회의 제목" error={err("title")} className="col-span-full">{(id) => <input id={id} className={ctl} value={m.title} aria-invalid={!!err("title")} placeholder="예: 12월 2주차 영업 주간 회의" onChange={(e) => set("title", e.target.value)} />}</Row>
        <fieldset className="col-span-full flex flex-col gap-1">
          <legend className={cn(lbl, "mb-1")}>참석자 선택</legend>
          {members.length === 0
            ? <p className="text-[12.5px] text-muted">체크박스로 고를 참석자 목록이 없습니다. 회의록 목록의 &apos;참석자 목록&apos;에서 이름을 추가하세요.</p>
            : (
              <div className="flex flex-wrap gap-x-4 gap-y-1.5 py-1 text-[13.5px]" data-testid="attendee-checks">
                <label className="flex items-center gap-1 font-medium"><input type="checkbox" checked={members.every((n) => hasAttendee(m.attendees, n))}
                  onChange={(e) => set("attendees", toggleAttendees(m.attendees, members, e.target.checked, members))} />전체</label>
                {members.map((n) => (
                  <label key={n} className="flex items-center gap-1"><input type="checkbox" checked={hasAttendee(m.attendees, n)}
                    onChange={(e) => set("attendees", toggleAttendees(m.attendees, [n], e.target.checked, members))} />{n}</label>
                ))}
              </div>
            )}
        </fieldset>
        <Row label="참석자" error={err("attendees")} className="col-span-full">{(id) => <input id={id} className={ctl} value={m.attendees} placeholder="체크박스로 고르거나 직접 입력(쉼표로 구분)" onChange={(e) => set("attendees", e.target.value)} />}</Row>
      </section>

      <section className="flex flex-col gap-3 rounded-lg border border-line bg-surface p-[18px]">
        <h2 className="text-[15px] font-bold">회의 내용</h2>
        <Row label="안건" error={err("agenda")}>{(id) => <textarea id={id} rows={3} className={ctl} value={m.agenda} placeholder="한 줄에 하나씩" onChange={(e) => set("agenda", e.target.value)} />}</Row>
        <Row label="논의 내용" error={err("discussion")}>{(id) => <textarea id={id} rows={8} className={ctl} value={m.discussion} onChange={(e) => set("discussion", e.target.value)} />}</Row>
        <Row label="결정 사항" error={err("decisions")}>{(id) => <textarea id={id} rows={4} className={ctl} value={m.decisions} onChange={(e) => set("decisions", e.target.value)} />}</Row>
      </section>

      <section className="flex flex-col gap-2 rounded-lg border border-line bg-surface p-[18px]">
        <div className="flex items-center justify-between">
          <h2 className="text-[15px] font-bold">할 일</h2>
          <Button size="sm" disabled={m.tasks.length >= MAX_TASKS} onClick={() => set("tasks", [...m.tasks, blankTask()])}>+ 할 일 추가</Button>
        </div>
        {err("tasks") && <p className="text-[12.5px] text-danger">{err("tasks")}</p>}
        <div className="overflow-x-auto">
          <table className="w-full min-w-[620px] text-[13px]" data-testid="task-editor">
            <thead><tr className="text-left text-[11.5px] text-muted">
              <th className="w-8 px-1 py-1">No</th><th className="px-1 py-1">내용</th><th className="w-[140px] px-1 py-1">담당자</th><th className="w-[150px] px-1 py-1">기한</th><th className="w-12 px-1 py-1">완료</th><th className="w-12" />
            </tr></thead>
            <tbody>
              {m.tasks.map((t, i) => (
                <tr key={i} className="align-top">
                  <td className="num px-1 py-1.5 text-muted">{i + 1}</td>
                  <td className="px-1 py-1">
                    <input aria-label={`할 일 ${i + 1} 내용`} className={ctl} value={t.content} aria-invalid={!!err(`tasks.${i}.content`)} onChange={(e) => setTask(i, { content: e.target.value })} />
                    {err(`tasks.${i}.content`) && <p className="text-[12.5px] text-danger">{err(`tasks.${i}.content`)}</p>}
                  </td>
                  <td className="px-1 py-1"><input aria-label={`할 일 ${i + 1} 담당자`} className={ctl} value={t.owner} onChange={(e) => setTask(i, { owner: e.target.value })} /></td>
                  <td className="px-1 py-1">
                    <input aria-label={`할 일 ${i + 1} 기한`} type="date" className={ctl} value={t.dueDate} aria-invalid={!!err(`tasks.${i}.dueDate`)} onChange={(e) => setTask(i, { dueDate: e.target.value })} />
                    {err(`tasks.${i}.dueDate`) && <p className="text-[12.5px] text-danger">{err(`tasks.${i}.dueDate`)}</p>}
                  </td>
                  <td className="px-1 py-2.5 text-center"><input aria-label={`할 일 ${i + 1} 완료`} type="checkbox" checked={t.done} onChange={(e) => setTask(i, { done: e.target.checked })} /></td>
                  <td className="px-1 py-1"><Button size="sm" variant="danger" aria-label={`할 일 ${i + 1} 빼기`} onClick={() => set("tasks", m.tasks.filter((_, j) => j !== i))}>빼기</Button></td>
                </tr>
              ))}
              {m.tasks.length === 0 && <tr><td colSpan={6} className="py-3 text-center text-muted">할 일이 없습니다. 필요하면 &apos;+ 할 일 추가&apos;를 누르세요.</td></tr>}
            </tbody>
          </table>
        </div>
        <p className="text-[12px] text-muted">내용·담당자·기한이 모두 빈 줄은 저장하지 않습니다.</p>
      </section>

      <section className="grid grid-cols-4 gap-3 rounded-lg border border-line bg-surface p-[18px] max-[760px]:grid-cols-2">
        <h2 className="col-span-full text-[15px] font-bold">다음 회의 · 비고</h2>
        <Row label="다음 회의 일자" error={err("nextDate")}>{(id) => <input id={id} type="date" className={ctl} value={m.nextDate} aria-invalid={!!err("nextDate")} onChange={(e) => set("nextDate", e.target.value)} />}</Row>
        <Row label="다음 회의 메모" error={err("nextNote")} className="col-span-3 max-[760px]:col-span-1">{(id) => <input id={id} className={ctl} value={m.nextNote} placeholder="준비할 것, 장소 등" onChange={(e) => set("nextNote", e.target.value)} />}</Row>
        <Row label="비고" error={err("remark")} className="col-span-full">{(id) => <textarea id={id} rows={2} className={ctl} value={m.remark} onChange={(e) => set("remark", e.target.value)} />}</Row>
      </section>

      <div className="flex gap-2">
        <Button type="submit" variant="primary" disabled={busy}>{busy ? "저장 중…" : editing ? "수정 저장" : "등록"}</Button>
        <Button asChild><Link href={cancelHref}>취소</Link></Button>
      </div>
    </form>
  );
}
