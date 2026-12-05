import Link from "next/link";
import { DetailPanel } from "@/components/detail-panel";
import { Button } from "@/components/ui/button";
import { PageHead } from "@/components/ui/panel";
import type { CurrentUser } from "@/lib/auth/session";
import { isDateString, todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { bookHref, one, parseBookFilter, TERMS, uuidOrEmpty, type DocKind } from "../lib";
import { getDocumentDetail, getPartnerSummary, getVatRounding, listDocuments, listPartnerOptions } from "../server/queries";
import { DocumentTable, SummaryTable } from "./book";
import { DocumentDetailView } from "./document-detail";
import { DocumentForm } from "./document-form";
import { ImportPanel } from "./import-panel";
import { StatusBadge } from "@/components/status-badge";

type Params = Record<string, string | string[] | undefined>;

export async function BookPage({ kind, user, params }: { kind: DocKind; user: CurrentUser; params: Params }) {
  const t = TERMS[kind];
  const db = getDb();
  const today = todayKst();
  const filter = parseBookFilter(params, isDateString);
  const docId = uuidOrEmpty(params.doc);
  const canCreate = can(user.role, `document.create.${kind}`);
  const canUpdate = can(user.role, "document.update");
  const form = one(params.form);
  const creating = form === "new" && canCreate;

  const [summary, list, detail] = await Promise.all([
    getPartnerSummary(db, kind, today),
    listDocuments(db, kind, filter, today),
    docId && !creating ? getDocumentDetail(db, kind, docId, today) : null,
  ]);
  const editing = form === "edit" && canUpdate && detail !== null;
  const [partners, rounding] = creating || editing
    ? await Promise.all([listPartnerOptions(db, kind, detail?.partnerId), getVatRounding(db)])
    : [[], "FLOOR" as const];
  const closeHref = bookHref(kind, filter);
  const docHref = docId ? bookHref(kind, filter, { page: filter.page, doc: docId }) : closeHref;

  return (
    <>
      <PageHead sticky crumb="거래처 원장" title={t.title} action={canCreate && (
        <div className="flex flex-wrap gap-2">
          <Button asChild><a href={`/api/template/${kind === "SALES" ? "ar" : "ap"}`}>엑셀 양식</a></Button>
          <Button asChild><Link scroll={false} href={bookHref(kind, filter, { page: filter.page, form: "import" })}>엑셀 올리기</Link></Button>
          <Button asChild variant={t.tone}><Link scroll={false} href={bookHref(kind, filter, { page: filter.page, form: "new" })}>+ {t.doc} 등록</Link></Button>
        </div>)}>
        {kind === "SALES" ? "용진솔루션이 매출처에 판매하고 아직 받지 못한 금액입니다." : "용진솔루션이 매입처에서 구매하고 아직 지급하지 않은 금액입니다."} 한 전표에 {t.pay}을 여러 번 나눠 등록할 수 있습니다.
      </PageHead>
      <SummaryTable kind={kind} rows={summary} filter={filter} />
      <DocumentTable kind={kind} list={list} filter={filter} selected={docId} canExport={can(user.role, "export.read")} canUpdate={canUpdate} partnerName={summary.find((s) => s.id === filter.partner)?.name} />

      {form === "import" && canCreate && (
        <DetailPanel key="import" crumb={t.title} title={`${t.doc} 엑셀 올리기`} closeHref={closeHref} keepOpen>
          <ImportPanel type="documents" kind={kind} templateHref={`/api/template/${kind === "SALES" ? "ar" : "ap"}`} closeHref={closeHref} />
        </DetailPanel>
      )}
      {creating && (
        <DetailPanel key="new" crumb={t.title} title={`${t.doc} 등록`} closeHref={closeHref} keepOpen>
          <DocumentForm kind={kind} partners={partners} today={today} rounding={rounding} basePath={closeHref} defaultPartner={filter.partner} />
        </DetailPanel>
      )}
      {detail && editing && (
        <DetailPanel key={`edit-${detail.id}`} crumb={`${t.doc} 전표 · ${detail.docNo}`} title={`${t.doc} 수정`} closeHref={docHref} keepOpen>
          <DocumentForm kind={kind} partners={partners} today={today} rounding={detail.vatRounding} basePath={closeHref} doc={{
            id: detail.id, version: detail.version, partnerId: detail.partnerId, docDate: detail.docDate, dueDate: detail.dueDate,
            taxType: detail.taxType, memo: detail.memo, taxInvoiceNo: detail.taxInvoiceNo, vat: detail.vat.toString(), partnerLocked: detail.payments.length > 0, paid: detail.paid.toString(),
            lines: detail.lines.map((l) => ({ itemName: l.itemName, spec: l.spec, quantity: String(l.quantity), unitPrice: l.unitPrice.toString() })),
          }} />
        </DetailPanel>
      )}
      {detail && !editing && (
        <DetailPanel key={detail.id} crumb={`${t.doc} 전표 · ${detail.docNo}`} title={detail.partner} badge={<StatusBadge status={detail.status} kind={kind} />} closeHref={closeHref}>
          <DocumentDetailView doc={detail} today={today} canPay={can(user.role, "payment.write")} canUpdate={canUpdate} canDelete={can(user.role, "document.delete")}
            editHref={bookHref(kind, filter, { page: filter.page, doc: detail.id, form: "edit" })} closeHref={closeHref} />
        </DetailPanel>
      )}
      {docId && !creating && !detail && (
        <DetailPanel key="missing" crumb={t.title} title="전표를 찾을 수 없습니다" closeHref={closeHref}><p className="text-muted">삭제되었거나 주소가 잘못되었습니다. 목록에서 다시 선택하세요.</p></DetailPanel>
      )}
    </>
  );
}
