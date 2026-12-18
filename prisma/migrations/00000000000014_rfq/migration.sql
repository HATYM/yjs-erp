-- 견적요청: 고객 요청 품목을 정리해 여러 매입처에 메일로 견적을 의뢰한다.
-- 매입처 소싱 구분(국내·해외). 해외 매입처에는 영어로 보낸다.
ALTER TABLE "Partner" ADD COLUMN "sourcing" TEXT NOT NULL DEFAULT '';
ALTER TABLE "Partner" ADD CONSTRAINT partner_sourcing CHECK ("sourcing" IN ('', '국내', '해외'));

-- 요청 번호 YYMMDD#NN 의 날짜별 일련번호
CREATE TABLE "RfqCounter" (
  "day" TEXT NOT NULL,
  "lastSeq" INTEGER NOT NULL,
  CONSTRAINT "RfqCounter_pkey" PRIMARY KEY ("day"),
  CONSTRAINT rfq_counter_day CHECK ("day" ~ '^\d{6}$')
);

CREATE TABLE "Rfq" (
  "id" UUID NOT NULL,
  "rfqNo" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "customerId" UUID,
  "dueDate" DATE,
  "note" TEXT NOT NULL DEFAULT '',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdBy" UUID NOT NULL,
  "updatedBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  "deletedAt" TIMESTAMPTZ(3),
  CONSTRAINT "Rfq_pkey" PRIMARY KEY ("id"),
  CONSTRAINT rfq_title CHECK (btrim("title") <> ''),
  CONSTRAINT rfq_no CHECK ("rfqNo" ~ '^\d{6}#\d{2,}$')
);
CREATE UNIQUE INDEX "Rfq_rfqNo_key" ON "Rfq"("rfqNo");
CREATE INDEX "Rfq_createdAt_idx" ON "Rfq"("createdAt");
ALTER TABLE "Rfq" ADD CONSTRAINT "Rfq_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Rfq" ADD CONSTRAINT "Rfq_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Rfq" ADD CONSTRAINT "Rfq_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 품목은 요청을 수정할 때 통째로 바꾼다
CREATE TABLE "RfqLine" (
  "id" UUID NOT NULL,
  "rfqId" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "condition" TEXT NOT NULL DEFAULT '',
  "pn" TEXT NOT NULL DEFAULT '',
  "pn2" TEXT NOT NULL DEFAULT '',
  "itemName" TEXT NOT NULL DEFAULT '',
  "quantity" INTEGER NOT NULL,
  "note" TEXT NOT NULL DEFAULT '',
  CONSTRAINT "RfqLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT rfq_line_qty CHECK ("quantity" > 0),
  CONSTRAINT rfq_line_item CHECK (btrim("itemName") <> '' OR btrim("pn") <> '')
);
CREATE UNIQUE INDEX "RfqLine_rfqId_seq_key" ON "RfqLine"("rfqId", "seq");
ALTER TABLE "RfqLine" ADD CONSTRAINT "RfqLine_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 업체별 발송 기록. 다시 보내면 줄이 하나 더 생긴다(고치거나 지우지 않는다)
CREATE TABLE "RfqSend" (
  "id" UUID NOT NULL,
  "rfqId" UUID NOT NULL,
  "partnerId" UUID NOT NULL,
  "partnerName" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "language" TEXT NOT NULL,
  "ok" BOOLEAN NOT NULL,
  "error" TEXT NOT NULL DEFAULT '',
  "sentBy" UUID NOT NULL,
  "sentAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "RfqSend_pkey" PRIMARY KEY ("id"),
  CONSTRAINT rfq_send_language CHECK ("language" IN ('ko', 'en'))
);
CREATE INDEX "RfqSend_rfqId_sentAt_idx" ON "RfqSend"("rfqId", "sentAt");
ALTER TABLE "RfqSend" ADD CONSTRAINT "RfqSend_rfqId_fkey" FOREIGN KEY ("rfqId") REFERENCES "Rfq"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RfqSend" ADD CONSTRAINT "RfqSend_partnerId_fkey" FOREIGN KEY ("partnerId") REFERENCES "Partner"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RfqSend" ADD CONSTRAINT "RfqSend_sentBy_fkey" FOREIGN KEY ("sentBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "RfqCounter", "Rfq" TO yjs_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "RfqLine" TO yjs_app;
    GRANT SELECT, INSERT ON "RfqSend" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
