-- 전자세금계산서 승인번호. 숫자 24자리만 저장하고(하이픈은 화면에서 붙인다), 없으면 빈 문자열.
ALTER TABLE "Document" ADD COLUMN "taxInvoiceNo" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Document" ADD CONSTRAINT document_tax_invoice_no CHECK ("taxInvoiceNo" = '' OR "taxInvoiceNo" ~ '^[0-9]{24}$');
-- 매출끼리, 매입끼리 같은 승인번호를 두 번 쓰지 못한다(삭제한 전표는 제외).
CREATE UNIQUE INDEX "Document_kind_taxInvoiceNo_key" ON "Document"(kind, "taxInvoiceNo")
  WHERE "taxInvoiceNo" <> '' AND "deletedAt" IS NULL;
