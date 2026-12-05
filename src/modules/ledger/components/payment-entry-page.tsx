import Form from "next/form";
import Link from "next/link";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { PageHead, Panel } from "@/components/ui/panel";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { formatWon } from "@/lib/money";
import { cn } from "@/lib/utils";
import { DetailPanel } from "@/components/detail-panel";
import { METHOD_LABEL, one, TERMS, uuidOrEmpty, type DocKind } from "../lib";
import { listOpenDocuments, listPartnersWithBalance, listRecentPayments } from "../server/queries";
import { ImportPanel } from "./import-panel";
import { PartnerPaymentForm } from "./partner-payment-form";
import { PaymentActions } from "./payment-forms";

type Params = Record<string, string | string[] | undefined>;
const th = "border-b border-line bg-sunk px-2.5 py-2 text-left text-[11.5px] font-medium whitespace-nowrap text-muted";
const td = "border-b border-line px-2.5 py-2";

/** 수금 등록·지급 등록 메뉴. 권한(payment.write)은 호출하는 page.tsx 의 requirePage 가 검사한다 */
export async function PaymentEntryPage({ kind, params }: { kind: DocKind; params: Params }) {
  const t = TERMS[kind];
  const db = getDb();
  const today = todayKst();
  const partnerId = uuidOrEmpty(params.partner);
  const doneId = uuidOrEmpty(params.done);
  const [partners, docs, recent] = await Promise.all([
    listPartnersWithBalance(db, kind),
    partnerId ? listOpenDocuments(db, kind, partnerId, today) : [],
    listRecentPayments(db, kind, partnerId),
  ]);
  const partner = partners.find((p) => p.id === partnerId);
  const done = doneId ? recent.find((r) => r.id === doneId) : undefined;
  const here = `${t.entry}?partner=${partnerId}`;
  const signature = docs.map((d) => `${d.id}:${d.balance}`).join("|");

  return (
    <>
      <PageHead sticky crumb="거래처 원장" title={`${t.pay} 등록`} action={
        <div className="flex flex-wrap gap-2">
          <Button asChild><a href={`/api/template${t.entry}`}>엑셀 양식</a></Button>
          <Button asChild><Link scroll={false} href={`${t.entry}?${new URLSearchParams({ ...(partnerId && { partner: partnerId }), form: "import" })}`}>엑셀 올리기</Link></Button>
          <Button asChild><Link href={partnerId ? `${t.path}?partner=${partnerId}` : t.path}>{t.title} 보기</Link></Button>
        </div>}>
        {t.party}에서 {kind === "SALES" ? "받은" : "준"} 돈을 한 번에 입력하면, 잔액이 남은 전표에 만기가 빠른 순서로 나눠 등록합니다.
      </PageHead>
      {done && (
        <p role="status" className={cn("rounded-lg border px-[18px] py-3", kind === "SALES" ? "border-ar bg-ar-tint" : "border-ap bg-ap-tint")}>
          {done.payDate} {done.partner} {t.pay} <b className="num">{formatWon(done.amount)}원</b>을 전표 {done.docs.length}건({done.docs.map((d) => d.docNo).join(", ")})에 등록했습니다.
        </p>
      )}

      {one(params.form) === "import" && (
        <DetailPanel key="import" crumb={`${t.pay} 등록`} title={`${t.pay} 엑셀 올리기`} closeHref={partnerId ? here : t.entry} keepOpen>
          <ImportPanel type="payments" kind={kind} templateHref={`/api/template${t.entry}`} closeHref={partnerId ? here : t.entry} />
        </DetailPanel>
      )}
      <Panel title={`${t.party} 선택`} action={<span className="text-xs text-muted">잔액이 남은 {t.party} {partners.length}곳</span>}>
        <Form action={t.entry} scroll={false} className="flex flex-wrap items-center gap-2 px-[18px] py-3">
          <select name="partner" aria-label={t.party} defaultValue={partner ? partnerId : ""} key={partnerId}
            className="min-w-[320px] rounded-sm border border-line bg-surface px-2.5 py-1.5 text-[13px] max-[560px]:min-w-0 max-[560px]:flex-1">
            <option value="">{t.party}를 선택하세요</option>
            {partners.map((p) => <option key={p.id} value={p.id}>{p.name} · 잔액 {formatWon(p.balance)}원 ({p.count}건)</option>)}
          </select>
          <Button type="submit" size="sm">불러오기</Button>
        </Form>
        {partners.length === 0 && !partnerId && <p className="px-[18px] pb-4 text-muted">잔액이 남은 {t.party}가 없습니다. {t.title} 화면에서 {t.doc} 전표를 먼저 등록하세요.</p>}
        {partnerId && !partner && <p className="px-[18px] pb-4 text-muted">이 {t.party}는 잔액이 남은 전표가 없습니다. 다른 {t.party}를 고르세요.</p>}
      </Panel>

      {partner && docs.length > 0 && (
        <Panel title={<>{partner.name} · 전표별 {t.pay}액</>} action={<span className="text-xs text-muted">잔액 <Money value={partner.balance} />원</span>}>
          <PartnerPaymentForm key={signature} kind={kind} partnerId={partner.id} today={today} doneHref={here}
            docs={docs.map((d) => ({ id: d.id, docNo: d.docNo, docDate: d.docDate, dueDate: d.dueDate, total: d.total.toString(), balance: d.balance.toString(), status: d.status }))} />
        </Panel>
      )}

      <Panel title={partner ? `${partner.name} 최근 ${t.pay} 내역` : `최근 ${t.pay} 내역`} action={<span className="text-xs text-muted">최근 {recent.length}건</span>}>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-testid="recent-payments">
            <thead><tr>{[`${t.pay}일`, t.party, `${t.pay}액`, "방법", "전표별 금액", "메모", "등록자", ""].map((h, i) => <th key={h} className={cn(th, i === 2 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody>
              {recent.length === 0 && <tr><td colSpan={8} className="p-7 text-center text-muted">{t.pay} 내역이 없습니다.</td></tr>}
              {recent.map((r) => (
                <tr key={r.id} className={cn(r.canceled && "text-muted line-through", r.id === doneId && (kind === "SALES" ? "bg-ar-tint" : "bg-ap-tint"))}>
                  <td className={cn(td, "num whitespace-nowrap")}>{r.payDate}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.partner}{r.canceled && <span className="ml-1.5 rounded-full bg-sunk px-2 text-[11px] no-underline">취소</span>}</td>
                  <td className={cn(td, "text-right font-bold")}><Money value={r.amount} /></td>
                  <td className={cn(td, "whitespace-nowrap")}>{METHOD_LABEL[r.method]}</td>
                  <td className={cn(td, "text-[12px]")}>{r.docs.map((d) => <span key={d.docNo} className="mr-2 inline-block whitespace-nowrap"><span className="num">{d.docNo}</span> <Money value={d.amount} /></span>)}</td>
                  <td className={cn(td, "min-w-[120px]")}>{r.memo}</td>
                  <td className={cn(td, "whitespace-nowrap")}>{r.by}</td>
                  <td className={cn(td, "min-w-[150px] text-right no-underline")}>{!r.canceled && <PaymentActions kind={kind} today={today} payment={{ id: r.id, date: r.payDate, method: r.method, memo: r.memo, parts: r.parts }} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
