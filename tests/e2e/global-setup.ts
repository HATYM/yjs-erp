import { execSync } from "node:child_process";
import { seedBase } from "../../prisma/seed-data";
import { createUser } from "../../src/lib/auth/create-user";
import { createDb } from "../../src/lib/db";
import { ROLES } from "../../src/lib/permissions";

export default async function setup() {
  const url = process.env.E2E_OWNER_URL!;
  if (!url || !new URL(url).pathname.endsWith("_e2e")) throw new Error("E2E 는 이름이 _e2e 로 끝나는 DB에서만 실행합니다.");
  execSync("npx prisma migrate deploy", { stdio: "pipe", env: { ...process.env, MIGRATE_DATABASE_URL: url } });
  const db = createDb(url);
  await db.$executeRawUnsafe(`TRUNCATE "Company","Partner","Document","DocumentLine","Payment","PaymentAllocation","DocCounter","AuditLog","User","Session","Account","Verification","RateLimit","SiteCredential","DeliveryNote","DeliveryNoteLine","Product","DeliveryContact","DeliverySender","Meeting","MeetingTask","MeetingMember","Rfq","RfqLine","RfqSend","RfqCounter","RfqVendor" CASCADE`);
  await seedBase(db);
  for (const role of ROLES)
    await createUser(db, { name: role, email: `${role.toLowerCase()}@example.test`, role, password: process.env.E2E_PASSWORD!, mustChangePassword: false });
  await db.$disconnect();
}
