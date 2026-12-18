-- 견적요청 전용 업체 목록. 사업자번호 없이 구분·업체·담당자·직함·이메일만 관리한다(장부 거래처 Partner 와 별개).
CREATE TABLE "RfqVendor" (
  "id" UUID NOT NULL,
  "sourcing" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "contact" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL DEFAULT '',
  "email" TEXT NOT NULL,
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "RfqVendor_pkey" PRIMARY KEY ("id"),
  CONSTRAINT rfq_vendor_sourcing CHECK ("sourcing" IN ('국내', '해외')),
  CONSTRAINT rfq_vendor_name CHECK (btrim("name") <> ''),
  CONSTRAINT rfq_vendor_email CHECK ("email" ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')
);
-- 같은 메일 주소는 한 번만
CREATE UNIQUE INDEX "RfqVendor_email_key" ON "RfqVendor" ((lower(btrim("email"))));

-- 발송 기록은 견적 업체를 가리킨다(이전 기록의 매입처 연결은 남겨 둔다)
ALTER TABLE "RfqSend" ALTER COLUMN "partnerId" DROP NOT NULL;
ALTER TABLE "RfqSend" ADD COLUMN "vendorId" UUID;
ALTER TABLE "RfqSend" ADD CONSTRAINT "RfqSend_vendorId_fkey" FOREIGN KEY ("vendorId") REFERENCES "RfqVendor"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "RfqSend" ADD CONSTRAINT rfq_send_target CHECK ("partnerId" IS NOT NULL OR "vendorId" IS NOT NULL);
CREATE INDEX "RfqSend_vendorId_idx" ON "RfqSend"("vendorId");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "RfqVendor" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
