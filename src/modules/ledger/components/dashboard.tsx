import Link from "next/link";
import { Money } from "@/components/money";
import { StatusBadge } from "@/components/status-badge";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { TERMS, type DocKind } from "../lib";
import type { Dashboard } from "../server/queries";

function Kpi({ label, tone, sub, danger, children }: { label: string; tone: string; sub: string; danger?: boolean; children: React.ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1 rounded-lg border border-line bg-surface px-[18px] py-4" data-testid={`kpi-${label}`}>
      <span className="flex items-center gap-1.5 text-xs text-muted"><i className={cn("size-2 rounded-[2px]", tone)} />{label}</span>
      <span className={cn("num text-[22px] font-bold max-[560px]:text-lg", danger && "text-danger")}>{children}</span>
      <span className="text-xs text-muted">{sub}</span>
    </div>
  );
}

export function Kpis({ data, today }: { data: Dashboard; today: string }) {
  return (
    <div className="grid grid-cols-4 gap-3.5 max-[900px]:grid-cols-2 max-[480px]:grid-cols-1">
      <Kpi label="미수채권 잔액" tone="bg-ar" sub={`매출 ${data.ar.open}건 미결`}><Money value={data.ar.balance} /></Kpi>
      <Kpi label="미지급금 잔액" tone="bg-ap" sub={`매입 ${data.ap.open}건 미결`}><Money value={data.ap.balance} /></Kpi>
      <Kpi label="연체 미수" tone="bg-danger" sub={`${data.ar.overdueCount}건 · 만기 경과`} danger={data.ar.overdueCount > 0}><Money value={data.ar.overdue} /></Kpi>
      <Kpi label="이번 달 수금 / 지급" tone="bg-ok" sub={`${today.slice(0, 7).replace("-", ".")}월`}>
        <span className="block text-[17px] leading-tight whitespace-normal"><Money value={data.receipts} /> / <Money value={data.disbursements} /></span>
      </Kpi>
    </div>
  );
}

const docHref = (kind: DocKind, id: string) => `${TERMS[kind].path}?doc=${id}`;

export function RecentFeed({ rows }: { rows: Dashboard["feed"] }) {
  return (
    <Panel title="최근 거래" action={<Link className="rounded-md border border-line px-2.5 py-1 text-[12.5px]" href="/partners">원장 전체</Link>}>
      {rows.length === 0 && <p className="p-7 text-center text-muted">등록된 거래가 없습니다.</p>}
      <ul className="px-[18px] py-1.5">
        {rows.map((f) => {
          const t = TERMS[f.docKind];
          const tone = f.type === "DOCUMENT" ? (f.docKind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap") : f.docKind === "SALES" ? "bg-ok-tint text-ok" : "bg-sunk text-ink";
          return (
            <li key={f.key} className="border-b border-line last:border-0">
              <Link href={docHref(f.docKind, f.docId)} className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-2.5 py-2.5">
                <span className={cn("rounded-[4px] py-0.5 text-center text-[11px] font-bold", tone)}>{f.type === "DOCUMENT" ? t.doc : t.pay}</span>
                <span className="min-w-0"><span className="block truncate">{f.partner} · {f.detail}</span><small className="num text-muted">{f.date}</small></span>
                <Money value={f.amount} />
              </Link>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

export function DueList({ rows, total }: { rows: Dashboard["due"]; total: number }) {
  return (
    <Panel title="회수·지급 임박 (만기 30일 이내 · 연체)">
      {rows.length === 0 ? <p className="p-7 text-center text-muted">30일 안에 만기가 오는 건이 없습니다.</p> : (
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]">
            <thead className="bg-sunk text-left text-[11.5px] whitespace-nowrap text-muted">
              <tr>{["만기", "구분", "거래처", "잔액", "상태"].map((h) => <th key={h} className={cn("border-b border-line px-2.5 py-2 font-medium", h === "잔액" && "text-right")}>{h}</th>)}</tr>
            </thead>
            <tbody>
              {rows.map((d) => (
                <tr key={d.id} className="[&>td]:border-b [&>td]:border-line [&>td]:px-2.5 [&>td]:py-2">
                  <td className="num">{d.dueDate}</td>
                  <td><span className={cn("rounded-[4px] px-2 py-0.5 text-[11px] font-bold whitespace-nowrap", d.kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap")}>{d.kind === "SALES" ? "미수" : "미지급"}</span></td>
                  <td><Link className="hover:underline" href={docHref(d.kind, d.id)}>{d.partner}</Link></td>
                  <td className="text-right font-bold"><Money value={d.balance} /></td>
                  <td><StatusBadge status={d.status} kind={d.kind} /></td>
                </tr>
              ))}
            </tbody>
          </table>
          {total > rows.length && <p className="p-2.5 text-xs text-muted">전체 {total}건 중 만기가 빠른 {rows.length}건을 표시했습니다.</p>}
        </div>
      )}
    </Panel>
  );
}
