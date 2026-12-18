import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { PAGE_SIZE, parseRfqFilter, rfqHref } from "@/modules/rfq/lib";
import { DeleteRfq } from "@/modules/rfq/components/delete-rfq";
import { listRfqs } from "@/modules/rfq/server/queries";

export const metadata: Metadata = { title: "견적요청" };

const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2 align-middle [overflow-wrap:anywhere]";
const act = "inline-flex items-center rounded-md border border-line bg-surface px-2 py-1 text-[12px] hover:bg-sunk";
const day = (d: Date) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Seoul" }).format(d);

export default async function Page({ searchParams }: PageProps<"/rfq">) {
  const user = await requirePage("rfq.read");
  const f = parseRfqFilter(await searchParams);
  const list = await listRfqs(getDb(), f);
  const canWrite = can(user.role, "rfq.write");
  const deleteAny = can(user.role, "rfq.delete");
  const start = (list.page - 1) * PAGE_SIZE;
  return (
    <>
      <PageHead sticky crumb="영업" title="견적요청" action={canWrite && <Button asChild variant="primary"><Link href="/rfq/new">+ 견적요청 작성</Link></Button>}>
        고객이 요청한 품목을 정리해 여러 매입처에 한 번에 견적요청 메일을 보냅니다. 품목은 엑셀에서 복사해 붙여 넣을 수 있습니다.
      </PageHead>
      <Panel title="견적요청 목록" action={
        <div className="flex flex-wrap items-center gap-2">
          <Form action="/rfq" className="flex gap-1.5">
            <input name="q" aria-label="검색어" defaultValue={f.q} placeholder="번호·제목·고객·P/N·제품명·업체 검색" className="min-w-[260px] rounded-sm border border-line bg-surface px-2 py-1.5 text-[12.5px]" />
            <Button type="submit" size="sm">조회</Button>
          </Form>
          <span role="status" className="text-xs text-muted" data-testid="count">전체 {list.count}건{list.count > 0 && ` 중 ${start + 1}–${Math.min(start + PAGE_SIZE, list.count)}`}</span>
          {list.page > 1 && <Link className={act} href={rfqHref(f, { page: list.page - 1 })}>이전</Link>}
          {list.page < list.pages && <Link className={act} href={rfqHref(f, { page: list.page + 1 })}>다음</Link>}
        </div>}>
        <div className="overflow-auto">
          <table className="w-full min-w-[900px] text-[12.5px]" data-testid="rfqs">
            <thead><tr>{["요청 번호", "제목", "고객", "품목", "회신 기한", "발송", "작성자", "작성일", ""].map((h, i) => <th key={i} className={th}>{h}</th>)}</tr></thead>
            <tbody>
              {list.rows.length === 0 && <tr><td colSpan={9} className="p-7 text-center text-muted">견적요청이 없습니다.{canWrite && " 오른쪽 위 '+ 견적요청 작성'으로 만드세요."}</td></tr>}
              {list.rows.map((r) => (
                <tr key={r.id} className="hover:bg-sunk">
                  <td className={cn(td, "num whitespace-nowrap")}>{r.rfqNo}</td>
                  <td className={cn(td, "min-w-[220px] font-medium")}><Link className="hover:underline" href={`/rfq/${r.id}`}>{r.title}</Link></td>
                  <td className={td}>{r.customer || <span className="text-muted">—</span>}</td>
                  <td className={cn(td, "num text-right")}>{r.lineCount}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{r.dueDate || <span className="text-muted">—</span>}</td>
                  <td className={cn(td, "whitespace-nowrap")}>
                    {r.sentOk === 0 && r.sentFail === 0 ? <span className="text-muted">보내기 전</span>
                      : <><span className="text-ok">{r.sentOk}곳</span>{r.sentFail > 0 && <span className="ml-1.5 font-medium text-danger">실패 {r.sentFail}</span>}</>}
                  </td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.creatorName}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{day(r.createdAt)}</td>
                  <td className={cn(td, "whitespace-nowrap")}>
                    <div className="flex items-center gap-1">
                      <Link className={act} href={`/rfq/${r.id}`}>열기</Link>
                      {canWrite && <Link className={act} href={`/rfq/new?from=${r.id}`} aria-label={`${r.rfqNo} 복사`}>복사</Link>}
                      {canWrite && (deleteAny || r.createdBy === user.id) && <DeleteRfq id={r.id} label={`${r.rfqNo} ${r.title}`} />}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
