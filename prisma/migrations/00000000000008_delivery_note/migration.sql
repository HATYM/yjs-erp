-- 납품확인서 (NAS 납품확인서 시스템을 옮겨 온 것)
-- 사용자 연락처: 납품확인서 '보내는 담당자' 연락처로 쓴다.
ALTER TABLE "User" ADD COLUMN "phone" TEXT NOT NULL DEFAULT '';

CREATE TABLE "DeliveryNote" (
  "id" UUID NOT NULL,
  "noteDate" DATE NOT NULL,
  "senderCompany" TEXT NOT NULL,
  "senderAddress" TEXT NOT NULL,
  "senderName" TEXT NOT NULL,
  "senderPhone" TEXT NOT NULL DEFAULT '',
  "companyMode" TEXT NOT NULL DEFAULT 'default',
  "method" TEXT NOT NULL,
  "boxCount" INTEGER NOT NULL,
  "destAddress" TEXT NOT NULL DEFAULT '',
  "receiverCompany" TEXT NOT NULL,
  "receiverName" TEXT NOT NULL DEFAULT '',
  "receiverTitle" TEXT NOT NULL DEFAULT '',
  "receiverPhone" TEXT NOT NULL DEFAULT '',
  "cutLine" BOOLEAN NOT NULL DEFAULT true,
  "legacyId" INTEGER,
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdBy" UUID NOT NULL,
  "updatedBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  "deletedAt" TIMESTAMPTZ(3),
  CONSTRAINT "DeliveryNote_pkey" PRIMARY KEY ("id"),
  CONSTRAINT delivery_box CHECK ("boxCount" > 0),
  CONSTRAINT delivery_company_mode CHECK ("companyMode" IN ('default', 'manual')),
  CONSTRAINT delivery_required CHECK (btrim("senderCompany") <> '' AND btrim("senderAddress") <> '' AND btrim("senderName") <> '' AND btrim("receiverCompany") <> '')
);
CREATE UNIQUE INDEX "DeliveryNote_legacyId_key" ON "DeliveryNote"("legacyId");
CREATE INDEX "DeliveryNote_noteDate_idx" ON "DeliveryNote"("noteDate");
ALTER TABLE "DeliveryNote" ADD CONSTRAINT "DeliveryNote_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "DeliveryNote" ADD CONSTRAINT "DeliveryNote_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "DeliveryNoteLine" (
  "id" UUID NOT NULL,
  "noteId" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "pn" TEXT NOT NULL DEFAULT '',
  "description" TEXT NOT NULL DEFAULT '',
  "quantity" INTEGER NOT NULL,
  CONSTRAINT "DeliveryNoteLine_pkey" PRIMARY KEY ("id"),
  CONSTRAINT delivery_line_qty CHECK ("quantity" > 0),
  CONSTRAINT delivery_line_item CHECK (btrim("pn") <> '' OR btrim("description") <> '')
);
CREATE UNIQUE INDEX "DeliveryNoteLine_noteId_seq_key" ON "DeliveryNoteLine"("noteId", "seq");
ALTER TABLE "DeliveryNoteLine" ADD CONSTRAINT "DeliveryNoteLine_noteId_fkey" FOREIGN KEY ("noteId") REFERENCES "DeliveryNote"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- 품목(P/N) 목록. 대소문자·앞뒤 공백을 무시하고 P/N 이 겹치지 않는다.
CREATE TABLE "Product" (
  "id" UUID NOT NULL,
  "pn" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "source" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "Product_pkey" PRIMARY KEY ("id"),
  CONSTRAINT product_pn CHECK (btrim("pn") <> '' AND btrim("description") <> '')
);
CREATE UNIQUE INDEX "Product_pn_key" ON "Product"(lower(btrim("pn")));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "DeliveryNote" TO yjs_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "DeliveryNoteLine", "Product" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
