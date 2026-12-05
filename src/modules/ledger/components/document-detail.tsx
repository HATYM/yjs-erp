import Link from "next/link";
import { Money } from "@/components/money";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { formatTaxInvoiceNo, METHOD_LABEL, TAX_LABEL, TERMS } from "../lib";
import type { DocumentDetail } from "../server/queries";
import { td, th } from "./book";
import { DeleteDocument, PaymentActions, PaymentForm } from "./payment-forms";

function Big({ label, tone, children }: { label: string; tone?: string; children: React.ReactNode }) {
  return <div className={cn("rounded-md px-3 py-2.5", tone ?? "bg-sunk")}><small className="block text-[11px] text-muted">{label}</small><b className="text-[15px]">{children}</b></div>;
}

export function DocumentDetailView({ doc, today, canPay, canUpdate, canDelete, editHref, closeHref }: {
  doc: DocumentDetail; today: string; canPay: boolean; canUpdate: boolean; canDelete: boolean; editHref: string; closeHref: string;
}) {
  const t = TERMS[doc.kind];
  const hl = doc.balance === 0n ? "bg-ok-tint text-ok" : doc.kind === "SALES" ? "bg-ar-tint text-ar" : "bg-ap-tint text-ap";
  return (
    <>
      {canUpdate && <div className="flex justify-end"><Button asChild size="sm" variant={t.tone}><Link scroll={false} href={editHref}>전표 수정</Link></Button></div>}
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px] [&>dt]:text-muted">
        <dt>전표일 / 만기</dt><dd className="num">{doc.docDate} / {doc.dueDate}</dd>
        <dt>공급가 / 부가세</dt><dd><Money value={doc.supply} /> / <Money value={doc.vat} /> <span className="text-muted">({TAX_LABEL[doc.taxType]})</span></dd>
        <dt>세금계산서 승인번호</dt><dd className="num" data-testid="tax-invoice-no">{doc.taxInvoiceNo ? formatTaxInvoiceNo(doc.taxInvoiceNo) : <span className="text-muted">미입력</span>}</dd>
        <dt>등록</dt><dd>{doc.createdBy}</dd>
        {doc.memo && <><dt>메모</dt><dd>{doc.memo}</dd></>}
      </dl>
      <div className="shrink-0 overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead><tr>{["품목", "수량", "단가", "공급가"].map((h, i) => <th key={h} className={cn(th, i > 0 && "text-right")}>{h}</th>)}</tr></thead>
          <tbody>{doc.lines.map((l) => (
            <tr key={l.id}><td className={td}>{l.itemName}{l.spec && <div className="text-[11px] text-muted">{l.spec}</div>}</td><td className={cn(td, "num text-right")}>{l.quantity}</td>
              <td className={cn(td, "text-right")}><Money value={l.unitPrice} /></td><td className={cn(td, "text-right")}><Money value={l.supplyAmount} /></td></tr>
          ))}</tbody>
        </table>
      </div>
      <div className="grid shrink-0 grid-cols-3 gap-2.5 max-[560px]:grid-cols-1" data-testid="totals">
        <Big label="합계"><Money value={doc.total} /></Big>
        <Big label={`${t.pay}액 (${doc.payCount}회)`}><Money value={doc.paid} /></Big>
        <Big label={`${t.title} 잔액`} tone={hl}><Money value={doc.balance} /></Big>
      </div>
      <section className="shrink-0">
        <p className="mb-2 text-[13px] font-bold">{t.pay} 내역</p>
        <div className="overflow-x-auto">
          <table className="w-full text-[13px]" data-testid="payments">
            <thead><tr>{["회차", "일자", "방법", `${t.pay}액`, "잔액"].map((h, i) => <th key={h} className={cn(th, i > 2 && "text-right")}>{h}</th>)}</tr></thead>
            <tbody>
              {doc.payments.length === 0 && <tr><td colSpan={5} className="p-5 text-center text-muted">아직 {t.pay} 내역이 없습니다.</td></tr>}
              {doc.payments.map((p) => (
                <PaymentRow key={p.id} p={p} kind={doc.kind} canPay={canPay} today={today} />
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {doc.balance === 0n ? <p className="text-muted">잔액이 0원이라 이 전표는 {t.pay}이 끝났습니다.</p>
        : canPay && <PaymentForm key={`${doc.balance}-${doc.payments.length}`} kind={doc.kind} documentId={doc.id} total={doc.total.toString()} balance={doc.balance.toString()} docDate={doc.docDate} today={today} />}
      <div className="flex flex-wrap gap-2 border-t border-line pt-4">
          <Button asChild size="sm"><Link href={`/partners/${doc.partnerId}/ledger?kind=${doc.kind}`}>이 거래처 원장 보기</Link></Button>
          {canDelete && doc.paid === 0n && <DeleteDocument key={doc.version} id={doc.id} version={doc.version} docNo={doc.docNo} closeHref={closeHref} />}
      </div>
    </>
  );
}

function PaymentRow({ p, kind, canPay, today }: { p: DocumentDetail["payments"][number]; kind: DocumentDetail["kind"]; canPay: boolean; today: string }) {
  const strike = p.canceled && "text-muted line-through";
  const cell = "px-2.5 pt-2";
  return (
    <>
      <tr>
        <td className={cell}>{p.round ? `${p.round}회` : <span className="text-danger">취소</span>}</td>
        <td className={cn(cell, "num", strike)}>{p.date}</td><td className={cn(cell, strike)}>{METHOD_LABEL[p.method]}</td>
        <td className={cn(cell, "text-right", strike)}><Money value={p.amount} /></td>
        <td className={cn(cell, "text-right")}>{p.canceled ? "-" : <Money value={p.balance} />}</td>
      </tr>
      <tr><td colSpan={5} className="border-b border-line px-2.5 pt-0.5 pb-2 text-[11px] text-muted">
        {[p.memo, `등록 ${p.by}`].filter(Boolean).join(" · ")}
        {p.canceled ? <div className="text-danger">취소 사유: {p.cancelReason} ({p.canceledBy})</div> : canPay && <PaymentActions kind={kind} today={today} payment={{ id: p.id, date: p.date, method: p.method, memo: p.memo, parts: p.parts }} />}
      </td></tr>
    </>
  );
}
