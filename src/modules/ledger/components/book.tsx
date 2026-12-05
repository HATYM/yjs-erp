import Form from "next/form";
import Link from "next/link";
import { Money } from "@/components/money";
import { StatusBadge } from "@/components/status-badge";
import { Button } from "@/components/ui/button";
import { Panel } from "@/components/ui/panel";
import { cn } from "@/lib/utils";
import { bookHref, exportHref, FILTERS, formatTaxInvoiceNo, paidPercent, TERMS, type BookFilter, type DocKind, type SortKey } from "../lib";
import type { DocumentList, PartnerSummary } from "../server/queries";

export const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
export const td = "border-b border-line px-2.5 py-2";
const sumOf = <T,>(rows: T[], f: (r: T) => bigint) => rows.reduce((s, r) => s + f(r), 0n);

export function SummaryTable({ kind, rows, filter }: { kind: DocKind; rows: PartnerSummary; filter: BookFilter }) {
  const t = TERMS[kind];
  const sel = kind === "SALES" ? "bg-ar-tint" : "bg-ap-tint";
  return (
    <Panel title={`${t.party}별 잔액`} action={<span className="text-xs text-muted">행을 누르면 아래 목록이 그 거래처로 좁혀집니다</span>}>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="summary">
          <thead><tr>{[t.party, "전표", `${t.doc} 합계`, `${t.pay}액`, `${t.title} 잔액`, "연체", "최근 전표일", `최근 ${t.pay}일`].map((h, i) => <th key={h} className={cn(th, i > 0 && i < 6 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.length === 0 && <tr><td colSpan={8} className="p-7 text-center text-muted">등록된 {t.party}가 없습니다. 거래처 관리에서 먼저 등록하세요.</td></tr>}
            {rows.map((r) => {
              const on = filter.partner === r.id;
              return (
                <tr key={r.id} className={cn("relative hover:bg-sunk", on && sel)}>
                  <td className={cn(td, "min-w-[150px] whitespace-nowrap")}>
                    <Link scroll={false} aria-current={on || undefined} className="after:absolute after:inset-0" href={bookHref(kind, filter, { partner: on ? "" : r.id })}>{r.name}</Link>
                  </td>
                  <td className={cn(td, "num text-right")}>{r.count}</td>
                  <td className={cn(td, "text-right")}><Money value={r.total} /></td>
                  <td className={cn(td, "text-right")}><Money value={r.paid} /></td>
                  <td className={cn(td, "text-right font-bold")}><Money value={r.balance} /></td>
                  <td className={cn(td, "text-right", r.overdue ? "text-danger" : "text-muted")}>{r.overdue ? <Money value={r.overdue} /> : "-"}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{r.lastDocDate ?? <span className="text-muted">-</span>}</td>
                  <td className={cn(td, "num whitespace-nowrap")}>{r.lastPayDate ?? <span className="text-muted">-</span>}</td>
                </tr>
              );
            })}
          </tbody>
          <tfoot className="bg-sunk font-bold">
            <tr>
              <td className={td}>합계</td><td className={cn(td, "num text-right")}>{rows.reduce((s, r) => s + r.count, 0)}</td>
              {[sumOf(rows, (r) => r.total), sumOf(rows, (r) => r.paid), sumOf(rows, (r) => r.balance), sumOf(rows, (r) => r.overdue)].map((v, i) => <td key={i} className={cn(td, "text-right")}><Money value={v} /></td>)}
              <td className={td} colSpan={2} />
            </tr>
          </tfoot>
        </table>
      </div>
    </Panel>
  );
}

const input = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]";

export function DocumentTable({ kind, list, filter, partnerName, selected, canExport, canUpdate = false }: { kind: DocKind; list: DocumentList; filter: BookFilter; partnerName?: string; selected: string; canExport: boolean; canUpdate?: boolean }) {
  const t = TERMS[kind];
  const f = { ...filter, page: list.page };
  const sel = kind === "SALES" ? "bg-ar-tint" : "bg-ap-tint";
  const head = (label: string, key?: SortKey, right = false) => {
    const on = key === f.sort;
    return (
      <th key={label} className={cn(th, right && "text-right")} aria-sort={on ? (f.dir === "asc" ? "ascending" : "descending") : undefined}>
        {key ? <Link scroll={false} className="hover:text-ink" href={bookHref(kind, f, { sort: key, dir: on && f.dir === "desc" ? "asc" : "desc" })}>{label}{on ? (f.dir === "asc" ? " ▲" : " ▼") : ""}</Link> : label}
      </th>
    );
  };
  return (
    <Panel
      title={<>{t.doc} 전표{f.partner && <> · {partnerName ?? "거래처"} <Button asChild size="sm"><Link scroll={false} href={bookHref(kind, f, { partner: "" })}>전체 거래처</Link></Button></>}</>}
      action={<span className="flex items-center gap-2.5 text-xs text-muted">{list.count}건{canExport && <Button asChild size="sm"><a href={exportHref(kind, f)}>엑셀 다운로드</a></Button>}</span>}
    >
      <div className="flex flex-wrap items-center gap-2.5 px-[18px] py-3">
        <div className="flex flex-wrap gap-1.5">
          {FILTERS.map(([k, label]) => (
            <Link key={k} scroll={false} aria-current={f.status === k || undefined} href={bookHref(kind, f, { status: k })}
              className={cn("rounded-full border px-3 py-1 text-[12.5px]", f.status === k ? "border-ink bg-ink font-medium text-bg" : "border-line text-muted")}>{label}</Link>
          ))}
        </div>
        <Form key={`${f.q}|${f.from}|${f.to}`} action={t.path} scroll={false} className="flex flex-wrap items-center gap-1.5">
          {f.status !== "all" && <input type="hidden" name="status" value={f.status} />}
          {f.partner && <input type="hidden" name="partner" value={f.partner} />}
          <input type="hidden" name="sort" value={f.sort} /><input type="hidden" name="dir" value={f.dir} />
          <input name="from" type="date" aria-label="전표일 시작" defaultValue={f.from} className={input} /><span className="text-muted">~</span>
          <input name="to" type="date" aria-label="전표일 끝" defaultValue={f.to} className={input} />
          <input name="q" aria-label="검색" placeholder="전표번호·품목·거래처·승인번호 검색" defaultValue={f.q} className={cn(input, "w-[200px]")} />
          <Button type="submit" size="sm">조회</Button>
          {(f.q || f.from || f.to) && <Button asChild size="sm"><Link scroll={false} href={bookHref(kind, f, { q: "", from: "", to: "" })}>조건 지우기</Link></Button>}
        </Form>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]" data-testid="documents">
          <thead><tr>{head("일자", "date")}{head("전표번호", "no")}{head(t.party, "partner")}{head("품목")}{head("공급가", undefined, true)}{head("부가세", undefined, true)}{head("합계(VAT 포함)", "total", true)}{head(`${t.pay}액`, undefined, true)}{head("잔액", "balance", true)}{head(`${t.pay}률`)}{head("상태")}{head("만기", "due")}{canUpdate && head("")}</tr></thead>
          <tbody>
            {list.rows.length === 0 && <tr><td colSpan={13} className="p-7 text-center text-muted">조건에 맞는 전표가 없습니다.</td></tr>}
            {list.rows.map((d) => {
              const pc = paidPercent(d.total, d.paid);
              return (
                <tr key={d.id} className={cn("relative hover:bg-sunk", selected === d.id && sel)}>
                  <td className={cn(td, "num")}>{d.docDate}</td>
                  <td className={cn(td, "num whitespace-nowrap")}><Link scroll={false} className="after:absolute after:inset-0" href={bookHref(kind, f, { page: f.page, doc: d.id })}>{d.docNo}</Link>
                    {d.taxInvoiceNo && <div className="text-[10.5px] text-muted" title="전자세금계산서 승인번호">{formatTaxInvoiceNo(d.taxInvoiceNo)}</div>}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{d.partner}</td><td className={cn(td, "min-w-[160px]")}>{d.item}</td>
                  <td className={cn(td, "text-right")}><Money value={d.supply} /></td>
                  <td className={cn(td, "text-right")}><Money value={d.vat} /></td>
                  <td className={cn(td, "text-right font-medium")}><Money value={d.total} /></td>
                  <td className={cn(td, "text-right")}><Money value={d.paid} /><div className="text-[11px] text-muted">{d.payCount}회</div></td>
                  <td className={cn(td, "text-right font-bold")}><Money value={d.balance} /></td>
                  <td className={cn(td, "whitespace-nowrap")}>
                    <span className="inline-block h-1.5 w-[84px] overflow-hidden rounded-[3px] bg-sunk align-middle"><i className={cn("block h-full", kind === "SALES" ? "bg-ar" : "bg-ap")} style={{ width: `${pc}%` }} /></span>
                    <span className="num ml-1.5 text-[11px] text-muted">{pc}%</span>
                  </td>
                  <td className={td}><StatusBadge status={d.status} kind={kind} /></td>
                  <td className={cn(td, "num")}>{d.dueDate}</td>
                  {canUpdate && <td className={cn(td, "text-right")}><Button asChild size="sm" className="relative z-[1]"><Link scroll={false} aria-label={`${d.docNo} 수정`} href={bookHref(kind, f, { page: f.page, doc: d.id, form: "edit" })}>수정</Link></Button></td>}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {list.pages > 1 && (
        <nav aria-label="페이지" className="flex items-center justify-center gap-3 p-3">
          {list.page > 1 && <Button asChild size="sm"><Link scroll={false} href={bookHref(kind, f, { page: list.page - 1 })}>이전</Link></Button>}
          <span className="num text-xs text-muted">{list.page} / {list.pages}</span>
          {list.page < list.pages && <Button asChild size="sm"><Link scroll={false} href={bookHref(kind, f, { page: list.page + 1 })}>다음</Link></Button>}
        </nav>
      )}
    </Panel>
  );
}
