import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { uuidOrEmpty } from "@/modules/ledger/lib";
import { ADVANCED_FILTERS, EXCEL_MAX_LINES, historyHref, METHODS, PAGE_SIZES, parseHistoryFilter } from "@/modules/delivery/lib";
import { DeleteNote } from "@/modules/delivery/components/delete-note";
import { DeliveryTabs } from "@/modules/delivery/components/tabs";
import { listNotes, listSenders } from "@/modules/delivery/server/queries";

export const metadata: Metadata = { title: "납품 이력 조회" };

const th = "sticky top-0 z-[1] border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-semibold whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2 align-middle whitespace-pre-line [overflow-wrap:anywhere]";
const ctl = "rounded-sm border border-line bg-surface px-2 py-1.5 text-[12.5px]";
const act = "inline-flex items-center rounded-md border border-line bg-surface px-2 py-1 text-[12px] hover:bg-sunk";

export default async function Page({ searchParams }: PageProps<"/delivery/history">) {
  const user = await requirePage("delivery.read");
  const p = await searchParams;
  const f = parseHistoryFilter(p);
  const recent = uuidOrEmpty(p.recent);
  const db = getDb();
  const [list, staff] = await Promise.all([listNotes(db, f, recent), listSenders(db)]);
  const canWrite = can(user.role, "delivery.write");
  const start = (list.page - 1) * f.size;
  const pageNums = Array.from({ length: Math.min(5, list.pages) }, (_, i) => Math.max(1, Math.min(list.page - 2, list.pages - 4)) + i);
  const go = (page: number, label: string) => (page < 1 || page > list.pages
    ? <span key={label} className={cn(act, "opacity-40")}>{label}</span>
    : <Link key={label} className={cn(act, page === list.page && label === String(page) && "border-brand bg-brand text-on-brand")} href={historyHref(f, { page })}>{label}</Link>);
  return (
    <>
      <PageHead sticky crumb="영업" title="납품 이력 조회" action={<DeliveryTabs active="history" canWrite={canWrite} canManage={can(user.role, "product.manage")} />}>
        통합 업무 시스템 공용 DB · 전 직원 공유
      </PageHead>
      {recent && list.rows[0]?.id === recent && <p role="status" className="rounded-lg border border-ok bg-ok-tint px-[18px] py-3 text-ok">납품확인서를 저장했습니다. 맨 위 줄에서 PDF·Excel·출력을 이용하세요.</p>}
      <Panel title="조회 조건">
        <Form action="/delivery/history" className="flex flex-col gap-2 px-[18px] py-3 text-[12.5px]">
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex items-center gap-1">시작일<input type="date" name="from" defaultValue={f.from} className={ctl} /></label>
            <label className="flex items-center gap-1">종료일<input type="date" name="to" defaultValue={f.to} className={ctl} /></label>
            <label className="flex items-center gap-1">보내는 담당자
              <select name="sender" defaultValue={f.sender} className={ctl}><option value="">전체</option>{[...new Set([...staff.map((s) => s.name), f.sender].filter(Boolean))].map((n) => <option key={n}>{n}</option>)}</select></label>
            <label className="flex items-center gap-1">배송 방법
              <select name="method" defaultValue={f.method} className={ctl}><option value="">전체</option>{METHODS.map((m) => <option key={m}>{m}</option>)}</select></label>
            <input name="q" aria-label="통합 검색" defaultValue={f.q} placeholder="회사명·담당자·주소·P/N·Description 검색" className={cn(ctl, "min-w-[220px] flex-1")} />
            <label className="flex items-center gap-1">페이지당<select name="size" defaultValue={String(f.size)} className={ctl}>{PAGE_SIZES.map((n) => <option key={n}>{n}</option>)}</select></label>
            {f.asc && <input type="hidden" name="sort" value="asc" />}
            {f.adv && <input type="hidden" name="adv" value="1" />}
            <Button type="submit" size="sm" variant="primary">조회</Button>
            <Button asChild size="sm"><Link href={historyHref(f, { adv: !f.adv, page: 1 })}>상세 조건</Link></Button>
            <Button asChild size="sm"><Link href="/delivery/history">초기화</Link></Button>
          </div>
          {f.adv && (
            <div className="flex flex-wrap gap-2 rounded-md bg-sunk p-2.5" data-testid="advanced">
              {ADVANCED_FILTERS.map(([k, text]) => (
                <label key={k} className="flex flex-col gap-0.5 text-[11px] text-muted">{text}<input name={k} defaultValue={f[k]} placeholder={text} className={cn(ctl, "w-[150px]")} /></label>
              ))}
            </div>
          )}
        </Form>
      </Panel>
      <Panel title="납품 이력" action={
        <div className="flex flex-wrap items-center gap-1.5">
          <span role="status" className="text-xs text-muted" data-testid="count">전체 {list.count}건 중 {list.count ? start + 1 : 0}–{Math.min(start + f.size, list.count)}</span>
          {go(1, "«")}{go(list.page - 1, "‹")}{pageNums.map((n) => go(n, String(n)))}{go(list.page + 1, "›")}{go(list.pages, "»")}
        </div>}>
        <div className="max-h-[calc(100vh-300px)] min-h-[180px] overflow-auto">
          <table className="w-full min-w-[1160px] text-[12.5px]" data-testid="history">
            <thead><tr>
              <th className={th}>납품일자 <Link className="text-ar" title="날짜 정렬" href={historyHref(f, { asc: !f.asc, page: 1 })}>{f.asc ? "▲" : "▼"}</Link></th>
              {["보내는 담당자", "받는 회사", "받는 사람", "SKU (P/N)", "Description", "수량", "배송 방법", "BOX", "산출물"].map((h) => <th key={h} className={th}>{h}</th>)}
            </tr></thead>
            <tbody>
              {list.rows.length === 0 && <tr><td colSpan={10} className="p-7 text-center text-muted">조회된 납품 이력이 없습니다.</td></tr>}
              {list.rows.map((r) => {
                const label = `${r.noteDate} / ${r.receiverCompany}`;
                return (
                  <tr key={r.id} className={cn("hover:bg-sunk", r.id === recent && "bg-ar-tint")}>
                    <td className={cn(td, "num whitespace-nowrap")}>{r.noteDate}</td>
                    <td className={td}>{r.senderName}</td>
                    <td className={td}>{r.receiverCompany}</td>
                    <td className={td}>{`${r.receiverName} ${r.receiverTitle}`.trim()}</td>
                    <td className={td}>{r.lines.map((l) => l.pn).join("\n")}</td>
                    <td className={cn(td, "min-w-[230px]")}>{r.lines.map((l) => l.description).join("\n")}</td>
                    <td className={cn(td, "num")}>{r.lines.map((l) => l.quantity).join("\n")}</td>
                    <td className={cn(td, "whitespace-nowrap")}>{r.method}</td>
                    <td className={cn(td, "num")}>{r.boxCount}</td>
                    <td className={cn(td, "whitespace-nowrap")}>
                      <div className="flex flex-wrap items-center gap-1">
                        <Link className={act} href={`/delivery?view=${r.id}&print=1`} title="인쇄 창에서 'PDF로 저장'을 고르세요">PDF</Link>
                        {r.lines.length > EXCEL_MAX_LINES
                          ? <span className={cn(act, "opacity-40")} title={`엑셀 양식은 제품 ${EXCEL_MAX_LINES}줄까지입니다. PDF를 이용하세요.`}>Excel</span>
                          : <a className={act} href={`/api/delivery/${r.id}`}>Excel</a>}
                        <Link className={act} href={`/delivery?view=${r.id}&print=1`}>출력</Link>
                        <Link className={act} href={`/delivery?view=${r.id}`}>상세</Link>
                        {canWrite && <Link className={act} href={`/delivery?edit=${r.id}`} aria-label={`${label} 수정`}>수정</Link>}
                        {can(user.role, "delivery.delete") && <DeleteNote id={r.id} label={label} />}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <div className="border-t border-line bg-sunk px-3 py-2.5 font-bold" data-testid="total">합계 {list.count}건  |  제품 수량 {list.qty.toLocaleString("ko-KR")}개  |  BOX {list.box.toLocaleString("ko-KR")}개</div>
      </Panel>
    </>
  );
}
