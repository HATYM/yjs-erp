import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { addDays, isDateString, todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { one, TERMS, uuidOrEmpty, type DocKind } from "@/modules/ledger/lib";
import { getStatement } from "@/modules/ledger/server/statement";
import { formatBizNo, getPartner } from "@/modules/partners";

export const metadata: Metadata = { title: "거래처 원장" };

const input = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]";
const td = "border-b border-line px-2.5 py-2";
const big = "rounded-md bg-sunk px-3 py-2.5";

export default async function Page({ params, searchParams }: PageProps<"/partners/[id]/ledger">) {
  const user = await requirePage("partner.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const db = getDb();
  const partner = uuidOrEmpty(id) ? await getPartner(db, id) : null;
  if (!partner) notFound();

  const wanted = one(sp.kind);
  const kind: DocKind = wanted === "SALES" || wanted === "PURCHASE" ? wanted : partner.isSales ? "SALES" : "PURCHASE";
  const kinds = (["SALES", "PURCHASE"] as const).filter((k) => (k === "SALES" ? partner.isSales : partner.isPurchase) || k === kind);
  const date = (v: string) => (isDateString(v) ? v : "");
  const [from, to] = [date(one(sp.from)), date(one(sp.to))];
  const t = TERMS[kind];
  const s = await getStatement(db, id, kind, from, to);
  const today = todayKst();
  const href = (p: { kind?: DocKind; from?: string; to?: string }) => {
    const v = { kind, from, to, ...p };
    return `/partners/${id}/ledger?${new URLSearchParams({ kind: v.kind, ...(v.from && { from: v.from }), ...(v.to && { to: v.to }) })}`;
  };
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const tone = kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap";
  return (
    <>
      <PageHead crumb="거래처 원장" title={partner.name} action={
        <div className="flex flex-wrap gap-2">
          <Button asChild><Link href={`${t.path}?partner=${id}`}>{t.title} 화면</Link></Button>
          {can(user.role, "export.read") && <Button asChild><a href={`/api/export/ledger?${new URLSearchParams({ partner: id, kind, ...(from && { from }), ...(to && { to }) })}`}>엑셀 다운로드</a></Button>}
        </div>}>
        {[partner.isSales && "매출처", partner.isPurchase && "매입처"].filter(Boolean).join("·")} · 사업자번호 {formatBizNo(partner.bizNo)}{partner.contact && ` · 담당 ${partner.contact}`}{!partner.isActive && " · 사용 중지"}
      </PageHead>
      {kinds.length > 1 && (
        <nav aria-label="원장 구분" className="flex gap-1.5">
          {kinds.map((k) => <Link key={k} href={href({ kind: k })} aria-current={k === kind ? "page" : undefined} className={cn("rounded-full border px-3 py-1 text-[12.5px]", k === kind ? "border-ink bg-ink font-medium text-bg" : "border-line text-muted")}>{TERMS[k].title} 원장</Link>)}
        </nav>
      )}
      <Panel title={`${t.title} 원장`}>
        <Form key={`${kind}${from}${to}`} action={`/partners/${id}/ledger`} scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input type="hidden" name="kind" value={kind} />
          <input name="from" type="date" aria-label="시작일" defaultValue={from} className={input} /><span className="text-muted">~</span>
          <input name="to" type="date" aria-label="종료일" defaultValue={to} className={input} />
          <Button type="submit" size="sm">조회</Button>
          <Button asChild size="sm"><Link href={href({ from: monthStart, to: today })}>이번 달</Link></Button>
          <Button asChild size="sm"><Link href={href({ from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd })}>지난달</Link></Button>
          <Button asChild size="sm"><Link href={href({ from: "", to: "" })}>전체 기간</Link></Button>
        </Form>
        {from && to && from > to && <p role="alert" className="px-[18px] pb-3 text-[12.5px] text-danger">시작일이 종료일보다 늦습니다. 기간을 다시 선택하세요.</p>}
        <div className="grid grid-cols-4 gap-2.5 px-[18px] pb-4 max-[900px]:grid-cols-2 max-[480px]:grid-cols-1" data-testid="statement-totals">
          <div className={big}><small className="block text-[11px] text-muted">기초 잔액</small><b><Money value={s.opening} /></b></div>
          <div className={big}><small className="block text-[11px] text-muted">기간 {t.doc} (증가)</small><b><Money value={s.increase} /></b></div>
          <div className={big}><small className="block text-[11px] text-muted">기간 {t.pay} (감소)</small><b><Money value={s.decrease} /></b></div>
          <div className={cn(big, tone)}><small className="block text-[11px]">기말 잔액</small><b data-testid="closing"><Money value={s.closing} /></b></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-testid="statement">
            <thead><tr>{["일자", "적요", `${t.doc} (증가)`, `${t.pay} (감소)`, `${t.title} 잔액`].map((h, i) => <th key={h} className={cn("border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted", i > 1 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody>
              {(from || s.opening !== 0n) && <tr className="text-muted"><td className={td} /><td className={td}>기초 잔액</td><td className={td} /><td className={td} /><td className={cn(td, "text-right")}><Money value={s.opening} /></td></tr>}
              {s.rows.length === 0 && <tr><td colSpan={5} className="p-7 text-center text-muted">이 기간에 거래 내역이 없습니다.</td></tr>}
              {s.rows.map((r) => (
                <tr key={r.type + r.order + r.ref} className="relative hover:bg-sunk">
                  <td className={cn(td, "num")}>{r.date}</td>
                  <td className={cn(td, "min-w-[220px]")}><Link className="after:absolute after:inset-0" href={`${t.path}?doc=${r.ref}`}>{r.desc}</Link></td>
                  <td className={cn(td, "text-right")}>{r.increase ? <Money value={r.increase} /> : ""}</td><td className={cn(td, "text-right")}>{r.decrease ? <Money value={r.decrease} /> : ""}</td>
                  <td className={cn(td, "text-right font-bold")}><Money value={r.balance} /></td>
                </tr>
              ))}
            </tbody>
            <tfoot className="bg-sunk font-bold"><tr><td className={td} colSpan={2}>기말 잔액</td><td className={cn(td, "text-right")}><Money value={s.increase} /></td><td className={cn(td, "text-right")}><Money value={s.decrease} /></td><td className={cn(td, "text-right")}><Money value={s.closing} /></td></tr></tfoot>
          </table>
        </div>
      </Panel>
    </>
  );
}
