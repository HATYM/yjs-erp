import { createDb } from "@/lib/db";

const ownerUrl = process.env.TEST_MIGRATE_DATABASE_URL!;
if (!new URL(ownerUrl).pathname.endsWith("_test")) throw new Error("테스트 DB가 아닙니다.");

/** 앱과 같은 제한된 계정 */
export const app = createDb(process.env.TEST_DATABASE_URL!, 20);
/** 초기화·시드용 소유자 계정 */
export const owner = createDb(ownerUrl);

export async function reset() {
  await owner.$executeRawUnsafe(`TRUNCATE "Company","Partner","Document","DocumentLine","Payment","PaymentAllocation","DocCounter","AuditLog","User","Session","Account","Verification","SiteCredential","DeliveryNote","DeliveryNoteLine","Product","DeliveryContact","DeliverySender","Meeting","MeetingTask","MeetingMember","Rfq","RfqLine","RfqSend","RfqCounter","RfqVendor" CASCADE`);
}
export async function close() {
  await app.$disconnect();
  await owner.$disconnect();
}
