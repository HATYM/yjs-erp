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
import { ENTRY_LABEL } from "@/modules/ledger/io/reports";
import { one, TERMS, uuidOrEmpty, type DocKind } from "@/modules/ledger/lib";
import { getCombinedStatement, getStatement } from "@/modules/ledger/server/statement";
import { formatBizNo, getPartner } from "@/modules/partners";

export const metadata: Metadata = { title: "거래처 원장" };

type View = DocKind | "ALL";
const input = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]";
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2";
const big = "rounded-md bg-sunk px-3 py-2.5";
const blank = (v: bigint | null | undefined) => (v ? <Money value={v} /> : "");

export default async function Page({ params, searchParams }: PageProps<"/partners/[id]/ledger">) {
  const user = await requirePage("partner.read");
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const db = getDb();
  const partner = uuidOrEmpty(id) ? await getPartner(db, id) : null;
  if (!partner) notFound();

  const wanted = one(sp.kind);
  const view: View = wanted === "SALES" || wanted === "PURCHASE" || wanted === "ALL" ? wanted : partner.isSales ? "SALES" : "PURCHASE";
  const kinds = (["SALES", "PURCHASE"] as const).filter((k) => (k === "SALES" ? partner.isSales : partner.isPurchase) || k === view);
  const date = (v: string) => (isDateString(v) ? v : "");
  const [from, to] = [date(one(sp.from)), date(one(sp.to))];
  const today = todayKst();
  const href = (p: { kind?: View; from?: string; to?: string }) => {
    const v = { kind: view, from, to, ...p };
    return `/partners/${id}/ledger?${new URLSearchParams({ kind: v.kind, ...(v.from && { from: v.from }), ...(v.to && { to: v.to }) })}`;
  };
  const monthStart = `${today.slice(0, 7)}-01`;
  const lastMonthEnd = addDays(monthStart, -1);
  const exportHref = `/api/export/ledger?${new URLSearchParams({ partner: id, kind: view, ...(from && { from }), ...(to && { to }) })}`;
  const tab = (on: boolean) => cn("rounded-full border px-3 py-1 text-[12.5px] whitespace-nowrap", on ? "border-ink bg-ink font-medium text-bg" : "border-line bg-surface text-muted hover:text-ink");

  return (
    <>
      <PageHead sticky crumb="거래처 원장" title={partner.name} action={
        <div className="flex flex-wrap items-center gap-2">
          <nav aria-label="원장 구분" className="flex flex-wrap gap-1.5">
            <Link href={href({ kind: "ALL" })} aria-current={view === "ALL" ? "page" : undefined} className={tab(view === "ALL")}>미수·미지급 한번에 보기</Link>
            {kinds.map((k) => <Link key={k} href={href({ kind: k })} aria-current={k === view ? "page" : undefined} className={tab(k === view)}>{TERMS[k].title} 원장</Link>)}
          </nav>
          {view !== "ALL" && <Button asChild size="sm"><Link href={`${TERMS[view].path}?partner=${id}`}>{TERMS[view].title} 화면</Link></Button>}
          {can(user.role, "export.read") && <Button asChild size="sm"><a href={exportHref}>엑셀 다운로드</a></Button>}
        </div>}>
        {[partner.isSales && "매출처", partner.isPurchase && "매입처"].filter(Boolean).join("·")} · 사업자번호 {formatBizNo(partner.bizNo)}{partner.contact && ` · 담당 ${partner.contact}`}{!partner.isActive && " · 사용 중지"}
      </PageHead>
      <Panel title={view === "ALL" ? "미수채권·미지급금 원장" : `${TERMS[view].title} 원장`}>
        <Form key={`${view}${from}${to}`} action={`/partners/${id}/ledger`} scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input type="hidden" name="kind" value={view} />
          <input name="from" type="date" aria-label="시작일" defaultValue={from} className={input} /><span className="text-muted">~</span>
          <input name="to" type="date" aria-label="종료일" defaultValue={to} className={input} />
          <Button type="submit" size="sm">조회</Button>
          <Button asChild size="sm"><Link href={href({ from: monthStart, to: today })}>이번 달</Link></Button>
          <Button asChild size="sm"><Link href={href({ from: `${lastMonthEnd.slice(0, 7)}-01`, to: lastMonthEnd })}>지난달</Link></Button>
          <Button asChild size="sm"><Link href={href({ from: "", to: "" })}>전체 기간</Link></Button>
        </Form>
        {from && to && from > to && <p role="alert" className="px-[18px] pb-3 text-[12.5px] text-danger">시작일이 종료일보다 늦습니다. 기간을 다시 선택하세요.</p>}
        {view === "ALL" ? await Combined({ id, from, to }) : await Single({ id, kind: view, from, to })}
      </Panel>
    </>
  );
}

async function Single({ id, kind, from, to }: { id: string; kind: DocKind; from: string; to: string }) {
  const t = TERMS[kind];
  const s = await getStatement(getDb(), id, kind, from, to);
  const tone = kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap";
  return (
    <>
      <div className="grid grid-cols-4 gap-2.5 px-[18px] pb-4 max-[900px]:grid-cols-2 max-[480px]:grid-cols-1" data-testid="statement-totals">
        <div className={big}><small className="block text-[11px] text-muted">기초 잔액</small><b><Money value={s.opening} /></b></div>
        <div className={big}><small className="block text-[11px] text-muted">기간 {t.doc} (증가)</small><b><Money value={s.increase} /></b></div>
        <div className={big}><small className="block text-[11px] text-muted">기간 {t.pay} (감소)</small><b><Money value={s.decrease} /></b></div>
        <div className={cn(big, tone)}><small className="block text-[11px]">기말 잔액</small><b data-testid="closing"><Money value={s.closing} /></b></div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="statement">
          <thead><tr>{["일자", "적요", "공급가", "부가세", `${t.doc} 합계(VAT 포함)`, `${t.pay} (감소)`, `${t.title} 잔액`].map((h, i) => <th key={h} className={cn(th, i > 1 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody>
            {(from || s.opening !== 0n) && <tr className="text-muted"><td className={td} /><td className={td}>기초 잔액</td><td className={td} colSpan={4} /><td className={cn(td, "text-right")}><Money value={s.opening} /></td></tr>}
            {s.rows.length === 0 && <tr><td colSpan={7} className="p-7 text-center text-muted">이 기간에 거래 내역이 없습니다.</td></tr>}
            {s.rows.map((r) => (
              <tr key={r.type + r.order + r.ref} className="relative hover:bg-sunk">
                <td className={cn(td, "num whitespace-nowrap")}>{r.date}</td>
                <td className={cn(td, "min-w-[220px]")}><Link className="after:absolute after:inset-0" href={`${t.path}?doc=${r.ref}`}>{r.desc}</Link></td>
                <td className={cn(td, "text-right text-muted")}>{blank(r.supply)}</td>
                <td className={cn(td, "text-right text-muted")}>{blank(r.vat)}</td>
                <td className={cn(td, "text-right")}>{blank(r.increase)}</td>
                <td className={cn(td, "text-right")}>{blank(r.decrease)}</td>
                <td className={cn(td, "text-right font-bold")}><Money value={r.balance} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-sunk font-bold"><tr>
            <td className={td} colSpan={2}>기말 잔액</td>
            {[s.supply, s.vat, s.increase, s.decrease, s.closing].map((v, i) => <td key={i} className={cn(td, "text-right")}><Money value={v} /></td>)}
          </tr></tfoot>
        </table>
      </div>
    </>
  );
}

async function Combined({ id, from, to }: { id: string; from: string; to: string }) {
  const s = await getCombinedStatement(getDb(), id, from, to);
  const net = s.ar.closing - s.ap.closing;
  return (
    <>
      <div className="grid grid-cols-3 gap-2.5 px-[18px] pb-4 max-[700px]:grid-cols-1" data-testid="statement-totals">
        <div className={cn(big, "bg-ar-tint text-ar")}><small className="block text-[11px]">미수채권 기말 잔액 (받을 돈)</small><b data-testid="ar-closing"><Money value={s.ar.closing} /></b>
          <small className="mt-0.5 block text-[11px] text-muted">기간 매출 <Money value={s.ar.increase} /> · 수금 <Money value={s.ar.decrease} /></small></div>
        <div className={cn(big, "bg-ap-tint text-ap")}><small className="block text-[11px]">미지급금 기말 잔액 (줄 돈)</small><b data-testid="ap-closing"><Money value={s.ap.closing} /></b>
          <small className="mt-0.5 block text-[11px] text-muted">기간 매입 <Money value={s.ap.increase} /> · 지급 <Money value={s.ap.decrease} /></small></div>
        <div className={big}><small className="block text-[11px] text-muted">차감 (받을 돈 − 줄 돈)</small><b data-testid="net" className={net < 0n ? "text-danger" : undefined}><Money value={net} /></b></div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="combined">
          <thead><tr>{["일자", "구분", "적요", "공급가", "부가세", "합계(VAT 포함)", "수금·지급액", "미수채권 잔액", "미지급금 잔액"].map((h, i) => <th key={h} className={cn(th, i > 2 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody>
            {(from || s.ar.opening !== 0n || s.ap.opening !== 0n) && (
              <tr className="text-muted"><td className={td} colSpan={2} /><td className={td}>기초 잔액</td><td className={td} colSpan={4} />
                <td className={cn(td, "text-right")}><Money value={s.ar.opening} /></td><td className={cn(td, "text-right")}><Money value={s.ap.opening} /></td></tr>
            )}
            {s.rows.length === 0 && <tr><td colSpan={9} className="p-7 text-center text-muted">이 기간에 거래 내역이 없습니다.</td></tr>}
            {s.rows.map((r) => (
              <tr key={r.kind + r.type + r.order + r.ref} className="relative hover:bg-sunk">
                <td className={cn(td, "num whitespace-nowrap")}>{r.date}</td>
                <td className={td}><span className={cn("rounded-[4px] px-2 text-[11px] font-bold whitespace-nowrap", r.kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap")}>{ENTRY_LABEL[r.kind][r.type]}</span></td>
                <td className={cn(td, "min-w-[220px]")}><Link className="after:absolute after:inset-0" href={`${TERMS[r.kind].path}?doc=${r.ref}`}>{r.desc}</Link></td>
                <td className={cn(td, "text-right text-muted")}>{blank(r.supply)}</td>
                <td className={cn(td, "text-right text-muted")}>{blank(r.vat)}</td>
                <td className={cn(td, "text-right")}>{blank(r.increase)}</td>
                <td className={cn(td, "text-right")}>{blank(r.decrease)}</td>
                <td className={cn(td, "text-right", r.kind === "SALES" && "font-bold")}><Money value={r.arBalance} /></td>
                <td className={cn(td, "text-right", r.kind === "PURCHASE" && "font-bold")}><Money value={r.apBalance} /></td>
              </tr>
            ))}
          </tbody>
          <tfoot className="bg-sunk font-bold"><tr>
            <td className={td} colSpan={7}>기말 잔액</td>
            <td className={cn(td, "text-right")}><Money value={s.ar.closing} /></td><td className={cn(td, "text-right")}><Money value={s.ap.closing} /></td>
          </tr></tfoot>
        </table>
      </div>
    </>
  );
}
