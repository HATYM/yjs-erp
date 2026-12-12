-- 납품확인서 출력 옵션(용지 A4/A5, 취급주의 이미지)과 품목 줄의 비고/Serial Number
ALTER TABLE "DeliveryNote"
  ADD COLUMN "paperSize" TEXT NOT NULL DEFAULT 'A4',
  ADD COLUMN "caution" BOOLEAN NOT NULL DEFAULT true,
  ADD CONSTRAINT delivery_paper_size CHECK ("paperSize" IN ('A4', 'A5'));

ALTER TABLE "DeliveryNoteLine" ADD COLUMN "remark" TEXT NOT NULL DEFAULT '';
