-- 메일을 보낸 적이 있는 견적 업체도 목록에서 지울 수 있게 한다.
-- 발송 기록(RfqSend)은 업체 이름·이메일을 복사해 두므로, 그런 업체는 행을 남기고 deletedAt 만 채운다(목록·발송 화면에서 빠짐).
ALTER TABLE "RfqVendor" ADD COLUMN "deletedAt" TIMESTAMPTZ(3);

SELECT yjs_app_policies();
