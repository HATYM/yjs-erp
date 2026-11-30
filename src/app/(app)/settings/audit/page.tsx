import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { isDateString } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { cn } from "@/lib/utils";
import { ACTIONS, diff, ENTITIES } from "@/modules/audit/lib";
import { listActors, listAudit, type AuditFilter } from "@/modules/audit/server/queries";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";

export const metadata: Metadata = { title: "감사 로그" };

const input = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]";
const td = "border-b border-line px-2.5 py-2 align-top";
const time = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul", dateStyle: "short", timeStyle: "medium" });
const oneOf = (map: object, v: string) => (Object.hasOwn(map, v) ? v : "");

export default async function Page({ searchParams }: PageProps<"/settings/audit">) {
  await requirePage("audit.read");
  const p = await searchParams;
  const date = (v: string) => (isDateString(v) ? v : "");
  const page = Number.parseInt(one(p.page), 10);
  const f: AuditFilter = {
    entity: oneOf(ENTITIES, one(p.entity)), action: oneOf(ACTIONS, one(p.action)), actor: uuidOrEmpty(p.actor), target: uuidOrEmpty(p.target),
    from: date(one(p.from)), to: date(one(p.to)), page: page > 0 && page < 100_000 ? page : 1,
  };
  const db = getDb();
  const [list, actors] = await Promise.all([listAudit(db, f), listActors(db)]);
  const href = (patch: Partial<AuditFilter>) => {
    const v = { ...f, page: 1, ...patch };
    const q = new URLSearchParams(Object.entries(v).filter(([k, x]) => x && !(k === "page" && x === 1)).map(([k, x]) => [k, String(x)])).toString();
    return q ? `/settings/audit?${q}` : "/settings/audit";
  };
  const options = (map: Record<string, string>) => Object.entries(map).map(([k, v]) => <option key={k} value={k}>{v}</option>);
  return (
    <>
      <PageHead crumb="설정" title="감사 로그">누가 언제 무엇을 바꿨는지 보여 줍니다. 기록은 화면에서 고치거나 지울 수 없습니다.</PageHead>
      <Panel title="변경 이력" action={<span className="text-xs text-muted">{list.count}건</span>}>
        <Form key={href({})} action="/settings/audit" scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <select name="entity" aria-label="대상" defaultValue={f.entity} className={input}><option value="">전체 대상</option>{options(ENTITIES)}</select>
          <select name="action" aria-label="작업" defaultValue={f.action} className={input}><option value="">전체 작업</option>{options(ACTIONS)}</select>
          <select name="actor" aria-label="사용자" defaultValue={f.actor} className={input}><option value="">전체 사용자</option>{actors.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}</select>
          <input name="from" type="date" aria-label="시작일" defaultValue={f.from} className={input} /><span className="text-muted">~</span>
          <input name="to" type="date" aria-label="종료일" defaultValue={f.to} className={input} />
          <Button type="submit" size="sm">조회</Button>
          <Button asChild size="sm"><Link scroll={false} href="/settings/audit">조건 지우기</Link></Button>
        </Form>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-testid="audit">
            <thead><tr>{["일시", "사용자", "대상", "작업", "변경 내용"].map((h) => <th key={h} className="border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted">{h}</th>)}</tr></thead>
            <tbody>
              {list.rows.length === 0 && <tr><td colSpan={5} className="p-7 text-center text-muted">조건에 맞는 기록이 없습니다.</td></tr>}
              {list.rows.map((r) => {
                const changes = diff(r.before, r.after);
                return (
                  <tr key={String(r.id)}>
                    <td className={cn(td, "num")}>{time.format(r.at)}</td>
                    <td className={cn(td, "whitespace-nowrap")}>{r.actor.name}</td>
                    <td className={cn(td, "whitespace-nowrap")}>{ENTITIES[r.entity as keyof typeof ENTITIES] ?? r.entity}{r.target && <div><Link scroll={false} className="num text-ar hover:underline" href={href({ entity: "", action: "", actor: "", from: "", to: "", target: r.entityId })}>{r.target}</Link></div>}</td>
                    <td className={cn(td, "whitespace-nowrap")}>{ACTIONS[r.action as keyof typeof ACTIONS] ?? r.action}</td>
                    <td className={cn(td, "min-w-[280px]")}>
                      {changes.length === 0 ? <span className="text-muted">-</span> : (
                        <details open={changes.length <= 4}><summary className="cursor-pointer text-xs text-muted">{changes.length}개 항목</summary>
                          <dl className="mt-1 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 [overflow-wrap:anywhere]">{changes.map((c) => (
                            <div key={c.field} className="contents"><dt className="text-muted">{c.field}</dt><dd>{c.before !== "-" && <><span className="text-muted line-through">{c.before}</span> → </>}{c.after}</dd></div>
                          ))}</dl>
                        </details>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {list.pages > 1 && (
          <nav aria-label="페이지" className="flex items-center justify-center gap-3 p-3">
            {list.page > 1 && <Button asChild size="sm"><Link href={href({ page: list.page - 1 })}>이전</Link></Button>}
            <span className="num text-xs text-muted">{list.page} / {list.pages}</span>
            {list.page < list.pages && <Button asChild size="sm"><Link href={href({ page: list.page + 1 })}>다음</Link></Button>}
          </nav>
        )}
      </Panel>
    </>
  );
}
