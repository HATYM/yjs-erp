import type { Metadata } from "next";
import Form from "next/form";
import Link from "next/link";
import { DetailPanel } from "@/components/detail-panel";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { requirePage } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { one, uuidOrEmpty } from "@/modules/ledger/lib";
import { formatBizNo, getPartner } from "@/modules/partners";
import { PartnerForm } from "@/modules/partners/components/partner-form";
import { listPartners, type PartnerFilter } from "@/modules/partners/server/queries";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "거래처 원장" };

const input = "rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px]";
const td = "border-b border-line px-2.5 py-2 whitespace-nowrap";

export default async function Page({ searchParams }: PageProps<"/partners">) {
  const user = await requirePage("partner.read");
  const p = await searchParams;
  const type = one(p.type);
  const f: PartnerFilter = { q: one(p.q).trim().slice(0, 100), type: type === "sales" || type === "purchase" ? type : "", inactive: one(p.inactive) === "1" };
  const canWrite = can(user.role, "partner.write");
  const href = (extra: Record<string, string> = {}) => {
    const q = new URLSearchParams({ ...(f.q && { q: f.q }), ...(f.type && { type: f.type }), ...(f.inactive && { inactive: "1" }), ...extra }).toString();
    return q ? `/partners?${q}` : "/partners";
  };
  const db = getDb();
  const editId = canWrite ? uuidOrEmpty(p.edit) : "";
  const [rows, editing] = await Promise.all([listPartners(db, f), editId ? getPartner(db, editId) : null]);
  return (
    <>
      <PageHead sticky crumb="거래처 원장" title="거래처 원장" action={canWrite && <Button asChild variant="primary"><Link scroll={false} href={href({ form: "new" })}>+ 거래처 등록</Link></Button>}>
        거래처를 누르면 일자순 증감과 누적 잔액을 볼 수 있습니다.
      </PageHead>
      <Panel title="거래처 목록" action={<span className="text-xs text-muted">{rows.length}곳</span>}>
        <Form key={href()} action="/partners" scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <input name="q" aria-label="검색" placeholder="상호·사업자번호·담당자 검색" defaultValue={f.q} className={cn(input, "w-[220px]")} />
          <select name="type" aria-label="유형" defaultValue={f.type} className={input}><option value="">전체 유형</option><option value="sales">매출처</option><option value="purchase">매입처</option></select>
          <label className="flex items-center gap-1.5 text-[13px]"><input type="checkbox" name="inactive" value="1" defaultChecked={f.inactive} />사용 중지 포함</label>
          <Button type="submit" size="sm">조회</Button>
        </Form>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-testid="partners">
            <thead><tr>{["상호", "유형", "사업자번호", "담당자", "연락처", "결제조건", "미수채권", "미지급금", "최근 전표일", "최근 결제일", ""].map((h, i) => <th key={i} className={cn("border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted", i >= 5 && i <= 7 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody>
              {rows.length === 0 && <tr><td colSpan={11} className="p-7 text-center text-muted">조건에 맞는 거래처가 없습니다.</td></tr>}
              {rows.map((r) => (
                <tr key={r.id} className="relative hover:bg-sunk">
                  <td className={td}><Link className="after:absolute after:inset-0" href={`/partners/${r.id}/ledger`}>{r.name}</Link>{!r.isActive && <span className="ml-1.5 rounded-full bg-sunk px-2 text-[11px] text-muted">사용 중지</span>}</td>
                  <td className={td}><span className="flex gap-1">{r.isSales && <span className="rounded-[4px] bg-ar-tint px-2 text-[11px] font-bold text-ar">매출처</span>}{r.isPurchase && <span className="rounded-[4px] bg-ap-tint px-2 text-[11px] font-bold text-ap">매입처{r.sourcing && ` · ${r.sourcing}`}</span>}</span></td>
                  <td className={cn(td, "num")}>{formatBizNo(r.bizNo)}</td><td className={td}>{r.contact}</td><td className={cn(td, "num")}>{r.phone}</td>
                  <td className={cn(td, "num text-right")}>{r.termDays}일</td>
                  <td className={cn(td, "text-right")}><Money value={r.ar} /></td><td className={cn(td, "text-right")}><Money value={r.ap} /></td>
                  <td className={cn(td, "num")}>{r.lastDocDate ?? <span className="text-muted">-</span>}</td>
                  <td className={cn(td, "num")}>{r.lastPayDate ?? <span className="text-muted">-</span>}</td>
                  <td className={cn(td, "text-right")}>{canWrite && <Button asChild size="sm" className="relative z-[1]"><Link scroll={false} aria-label={`${r.name} 수정`} href={href({ edit: r.id })}>수정</Link></Button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
      {canWrite && one(p.form) === "new" && <DetailPanel key="new" crumb="거래처" title="거래처 등록" closeHref={href()} keepOpen><PartnerForm closeHref={href()} /></DetailPanel>}
      {editing && (
        <DetailPanel key={editing.id} crumb="거래처" title={`${editing.name} 수정`} closeHref={href()} keepOpen>
          <PartnerForm closeHref={href()} partner={{
            id: editing.id, version: editing.version, name: editing.name, bizNo: editing.bizNo, ceo: editing.ceo, contact: editing.contact, phone: editing.phone, email: editing.email,
            address: editing.address, memo: editing.memo, isSales: editing.isSales, isPurchase: editing.isPurchase, isActive: editing.isActive, termDays: editing.termDays, sourcing: editing.sourcing,
          }} />
        </DetailPanel>
      )}
    </>
  );
}
