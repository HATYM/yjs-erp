-- 납품확인서 거래처 DB(받는 곳·보내는 곳에서 불러오기)와 보내는 담당자 목록

CREATE TABLE "DeliveryContact" (
  "id"        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "company"   TEXT NOT NULL CHECK (btrim("company") <> ''),
  "address"   TEXT NOT NULL DEFAULT '',
  "name"      TEXT NOT NULL DEFAULT '',
  "title"     TEXT NOT NULL DEFAULT '',
  "phone"     TEXT NOT NULL DEFAULT '',
  "source"    TEXT NOT NULL DEFAULT '직접 등록',
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
-- 다섯 칸이 모두 같은 거래처는 한 번만(대소문자·앞뒤 공백 무시)
CREATE UNIQUE INDEX "DeliveryContact_key" ON "DeliveryContact" (lower(btrim("company")), lower(btrim("name")), lower(btrim("title")), lower(btrim("phone")), lower(btrim("address")));

CREATE TABLE "DeliverySender" (
  "id"        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name"      TEXT NOT NULL CHECK (btrim("name") <> ''),
  "phone"     TEXT NOT NULL DEFAULT '',
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "DeliverySender_name_key" ON "DeliverySender" (lower(btrim("name")));

-- 지금까지의 납품 이력에 있는 받는 곳을 거래처로 넣어 둔다
INSERT INTO "DeliveryContact"("company", "address", "name", "title", "phone", "source", "createdAt", "updatedAt")
SELECT DISTINCT ON (lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")), lower(btrim("destAddress")))
  btrim("receiverCompany"), btrim("destAddress"), btrim("receiverName"), btrim("receiverTitle"), btrim("receiverPhone"), '이력', "createdAt", "createdAt"
FROM "DeliveryNote" WHERE "deletedAt" IS NULL AND btrim("receiverCompany") <> ''
ORDER BY lower(btrim("receiverCompany")), lower(btrim("receiverName")), lower(btrim("receiverTitle")), lower(btrim("receiverPhone")), lower(btrim("destAddress")), "noteDate" DESC, "createdAt" DESC
ON CONFLICT DO NOTHING;

GRANT SELECT, INSERT, UPDATE, DELETE ON "DeliveryContact", "DeliverySender" TO yjs_app;
SELECT yjs_app_policies();
