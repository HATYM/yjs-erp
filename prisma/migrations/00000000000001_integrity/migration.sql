-- ── CHECK ────────────────────────────────────────────────────
ALTER TABLE "Partner"
  ADD CONSTRAINT partner_bizno CHECK ("bizNo" ~ '^[0-9]{10}$'),
  ADD CONSTRAINT partner_type CHECK ("isSales" OR "isPurchase"),
  ADD CONSTRAINT partner_term CHECK ("termDays" BETWEEN 0 AND 3650);

ALTER TABLE "Document"
  ADD CONSTRAINT doc_supply CHECK ("supplyAmount" > 0),
  ADD CONSTRAINT doc_vat CHECK ("vatAmount" >= 0),
  ADD CONSTRAINT doc_total CHECK ("totalAmount" = "supplyAmount" + "vatAmount"),
  ADD CONSTRAINT doc_vat_free CHECK ("taxType" = 'TAXABLE' OR "vatAmount" = 0),
  ADD CONSTRAINT doc_due CHECK ("dueDate" >= "docDate");

ALTER TABLE "DocumentLine"
  ADD CONSTRAINT line_seq CHECK (seq > 0),
  ADD CONSTRAINT line_qty CHECK (quantity > 0),
  ADD CONSTRAINT line_price CHECK ("unitPrice" > 0),
  ADD CONSTRAINT line_supply CHECK ("supplyAmount"::numeric = quantity::numeric * "unitPrice");

ALTER TABLE "Payment"
  ADD CONSTRAINT pay_amount CHECK (amount > 0),
  ADD CONSTRAINT pay_cancel CHECK (
    ("canceledAt" IS NULL AND "canceledBy" IS NULL AND "cancelReason" IS NULL) OR
    ("canceledAt" IS NOT NULL AND "canceledBy" IS NOT NULL AND btrim("cancelReason") <> '' AND "cancelReason" IS NOT NULL));

ALTER TABLE "PaymentAllocation" ADD CONSTRAINT alloc_amount CHECK (amount > 0);

-- ── 커밋 시점 정합성 검사 ─────────────────────────────────────
CREATE FUNCTION assert_payment(pid uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE p "Payment"%ROWTYPE;
BEGIN
  SELECT * INTO p FROM "Payment" WHERE id = pid;
  IF NOT FOUND THEN RETURN; END IF;
  IF (SELECT coalesce(sum(amount), 0) FROM "PaymentAllocation" WHERE "paymentId" = pid) <> p.amount THEN
    RAISE EXCEPTION 'PAYMENT_ALLOCATION_SUM' USING ERRCODE = '23514';
  END IF;
  IF EXISTS (
    SELECT 1 FROM "PaymentAllocation" a JOIN "Document" d ON d.id = a."documentId"
    WHERE a."paymentId" = pid AND (d."partnerId" <> p."partnerId"
      OR (d.kind = 'SALES') <> (p.kind = 'RECEIPT'))
  ) THEN
    RAISE EXCEPTION 'PAYMENT_ALLOCATION_MISMATCH' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION assert_document(did uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE d "Document"%ROWTYPE; paid numeric; supply numeric;
BEGIN
  -- 앱이 잠금을 빠뜨려도 동시 결제로 초과되지 않도록 여기서도 잠근다.
  SELECT * INTO d FROM "Document" WHERE id = did FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;
  SELECT coalesce(sum(a.amount), 0) INTO paid
    FROM "PaymentAllocation" a JOIN "Payment" p ON p.id = a."paymentId"
    WHERE a."documentId" = did AND p."canceledAt" IS NULL;
  IF paid > d."totalAmount" THEN
    RAISE EXCEPTION 'DOCUMENT_OVERPAID' USING ERRCODE = '23514';
  END IF;
  IF d."deletedAt" IS NOT NULL AND paid > 0 THEN
    RAISE EXCEPTION 'DELETED_DOCUMENT_PAID' USING ERRCODE = '23514';
  END IF;
  SELECT coalesce(sum("supplyAmount"), 0) INTO supply FROM "DocumentLine" WHERE "documentId" = did;
  IF supply <> d."supplyAmount" THEN
    RAISE EXCEPTION 'DOCUMENT_LINE_SUM' USING ERRCODE = '23514';
  END IF;
END $$;

CREATE FUNCTION trg_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  PERFORM assert_payment(NEW.id);
  FOR r IN SELECT "documentId" FROM "PaymentAllocation" WHERE "paymentId" = NEW.id ORDER BY 1 LOOP
    PERFORM assert_document(r."documentId");
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    PERFORM assert_payment(OLD."paymentId"); PERFORM assert_document(OLD."documentId");
  END IF;
  IF TG_OP <> 'DELETE' THEN
    PERFORM assert_payment(NEW."paymentId"); PERFORM assert_document(NEW."documentId");
  END IF;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_document() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r record;
BEGIN
  PERFORM assert_document(NEW.id);
  FOR r IN SELECT "paymentId" FROM "PaymentAllocation" WHERE "documentId" = NEW.id LOOP
    PERFORM assert_payment(r."paymentId");
  END LOOP;
  RETURN NULL;
END $$;

CREATE FUNCTION trg_line() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'INSERT' THEN PERFORM assert_document(OLD."documentId"); END IF;
  IF TG_OP <> 'DELETE' THEN PERFORM assert_document(NEW."documentId"); END IF;
  RETURN NULL;
END $$;

CREATE CONSTRAINT TRIGGER payment_integrity AFTER INSERT OR UPDATE ON "Payment"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_payment();
CREATE CONSTRAINT TRIGGER allocation_integrity AFTER INSERT OR UPDATE OR DELETE ON "PaymentAllocation"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_allocation();
CREATE CONSTRAINT TRIGGER document_integrity AFTER INSERT OR UPDATE ON "Document"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_document();
CREATE CONSTRAINT TRIGGER line_integrity AFTER INSERT OR UPDATE OR DELETE ON "DocumentLine"
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION trg_line();

-- 등록된 결제는 메모와 취소 정보만 바꿀 수 있고, 취소는 되돌릴 수 없다.
CREATE FUNCTION trg_payment_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.kind, NEW."partnerId", NEW."payDate", NEW.amount, NEW.method, NEW."idempotencyKey", NEW."createdBy", NEW."createdAt")
     IS DISTINCT FROM
     (OLD.id, OLD.kind, OLD."partnerId", OLD."payDate", OLD.amount, OLD.method, OLD."idempotencyKey", OLD."createdBy", OLD."createdAt")
     OR (OLD."canceledAt" IS NOT NULL AND
         (NEW."canceledAt", NEW."canceledBy", NEW."cancelReason") IS DISTINCT FROM
         (OLD."canceledAt", OLD."canceledBy", OLD."cancelReason")) THEN
    RAISE EXCEPTION 'PAYMENT_IMMUTABLE' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER payment_immutable BEFORE UPDATE ON "Payment"
  FOR EACH ROW EXECUTE FUNCTION trg_payment_immutable();

-- ── 잔액 뷰와 상태 판정 ───────────────────────────────────────
CREATE VIEW document_balance AS
SELECT d.id, d.kind, d."docNo", d."partnerId", d."docDate", d."dueDate", d."totalAmount",
       coalesce(p.paid, 0)::bigint AS paid,
       (d."totalAmount" - coalesce(p.paid, 0))::bigint AS balance,
       coalesce(p.cnt, 0)::int AS "payCount"
FROM "Document" d
LEFT JOIN (
  SELECT a."documentId", sum(a.amount) AS paid, count(*) AS cnt
  FROM "PaymentAllocation" a JOIN "Payment" y ON y.id = a."paymentId"
  WHERE y."canceledAt" IS NULL GROUP BY a."documentId"
) p ON p."documentId" = d.id
WHERE d."deletedAt" IS NULL;

-- src/modules/ledger/lib/calc.ts 의 documentStatus 와 같은 규칙 (통합 테스트로 일치 확인)
CREATE FUNCTION document_status(total bigint, paid bigint, due date, today date) RETURNS text
LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE WHEN total - paid = 0 THEN 'DONE' WHEN due < today THEN 'OVERDUE'
              WHEN paid > 0 THEN 'PARTIAL' ELSE 'OPEN' END
$$;

-- ── 앱 계정 권한 (삭제는 품목 줄과 인증 데이터만) ─────────────
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT USAGE ON SCHEMA public TO yjs_app;
    GRANT SELECT, INSERT, UPDATE ON "Company", "Partner", "Document", "Payment", "DocCounter" TO yjs_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "DocumentLine", "User", "Session", "Account", "Verification" TO yjs_app;
    GRANT SELECT, INSERT ON "PaymentAllocation", "AuditLog" TO yjs_app;
    GRANT USAGE ON SEQUENCE "AuditLog_id_seq" TO yjs_app;
    GRANT SELECT ON document_balance TO yjs_app;
  END IF;
END $$;
