import { cn } from "@/lib/utils";
import { taskState, timeRange, type EditorMeeting } from "../lib";

export type SheetData = Omit<EditorMeeting, "id" | "version"> & { creatorName: string; updaterName: string; createdAt: string; updatedAt: string; edited: boolean };

const th = "w-[110px] border border-black/50 bg-black/5 px-2.5 py-1.5 text-left text-[12px] font-semibold whitespace-nowrap";
const td = "border border-black/50 px-2.5 py-1.5 align-top whitespace-pre-line [overflow-wrap:anywhere]";
const STATE = { done: "완료", late: "기한 지남", open: "진행" } as const;

function Block({ title, text }: { title: string; text: string }) {
  return (
    <section className="break-inside-avoid-page">
      <h2 className="mt-4 mb-1 border-b-2 border-black/80 pb-0.5 text-[14px] font-bold">{title}</h2>
      <p className="min-h-[2em] px-1 text-[13px] leading-relaxed whitespace-pre-line [overflow-wrap:anywhere]">{text || "—"}</p>
    </section>
  );
}

/** 회의록 A4 양식(화면 보기와 인쇄가 같은 모양) */
export function MeetingSheet({ d, today }: { d: SheetData; today: string }) {
  return (
    <article className="mx-auto w-full max-w-[186mm] bg-white p-1 text-[13px] text-black" data-testid="meeting-sheet">
      <header className="mb-3 flex items-end justify-between border-b-[3px] border-black pb-2">
        <h1 className="text-[22px] font-bold tracking-[0.3em]">{d.kind} 회의록</h1>
        <span className="text-[11.5px]">주식회사 용진솔루션</span>
      </header>
      <table className="w-full border-collapse">
        <tbody>
          <tr><th className={th}>회의 제목</th><td className={cn(td, "font-bold")} colSpan={3}>{d.title}</td></tr>
          <tr><th className={th}>회의일자</th><td className={td}>{d.meetingDate} {timeRange(d.startTime, d.endTime)}</td><th className={th}>회의 종류</th><td className={td}>{d.kind}</td></tr>
          <tr><th className={th}>방식</th><td className={td}>{d.method}</td><th className={th}>장소</th><td className={td}>{d.place}</td></tr>
          <tr><th className={th}>참석자</th><td className={td} colSpan={3}>{d.attendees}</td></tr>
        </tbody>
      </table>
      <Block title="안건" text={d.agenda} />
      <Block title="논의 내용" text={d.discussion} />
      <Block title="결정 사항" text={d.decisions} />
      <section className="break-inside-avoid-page">
        <h2 className="mt-4 mb-1 border-b-2 border-black/80 pb-0.5 text-[14px] font-bold">할 일</h2>
        {d.tasks.length === 0 ? <p className="px-1">—</p> : (
          <table className="w-full border-collapse" data-testid="tasks">
            <thead><tr>
              <th className={cn(th, "w-8 text-center")}>No</th><th className={cn(th, "w-auto")}>내용</th><th className={cn(th, "w-[90px]")}>담당자</th><th className={cn(th, "w-[90px]")}>기한</th><th className={cn(th, "w-[70px]")}>상태</th>
            </tr></thead>
            <tbody>
              {d.tasks.map((t, i) => {
                const s = taskState(t, today);
                return (
                  <tr key={i}>
                    <td className={cn(td, "text-center")}>{i + 1}</td>
                    <td className={cn(td, t.done && "text-black/55 line-through")}>{t.content}</td>
                    <td className={td}>{t.owner}</td>
                    <td className={cn(td, "num whitespace-nowrap")}>{t.dueDate}</td>
                    <td className={cn(td, "whitespace-nowrap", s === "late" && "font-bold text-danger print:text-black", s === "done" && "text-ok print:text-black")}>{t.done ? "☑ " : "☐ "}{STATE[s]}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </section>
      <section className="break-inside-avoid-page">
        <h2 className="mt-4 mb-1 border-b-2 border-black/80 pb-0.5 text-[14px] font-bold">다음 회의</h2>
        <p className="px-1 whitespace-pre-line">{[d.nextDate, d.nextNote].filter(Boolean).join("  ") || "—"}</p>
      </section>
      {d.remark && <Block title="비고" text={d.remark} />}
      <footer className="mt-6 flex justify-between border-t border-black/50 pt-1.5 text-[11px] text-black/60">
        <span>작성 {d.creatorName} · {d.createdAt}</span>
        {d.edited && <span>최종 수정 {d.updaterName} · {d.updatedAt}</span>}
      </footer>
    </article>
  );
}
