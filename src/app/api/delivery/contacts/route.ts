import { toXlsx } from "@/io/xlsx";
import { getCurrentUser } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit";
import { contactSheet } from "@/modules/delivery/io/excel";
import { attachment, fail } from "@/modules/delivery/server/http";

/** 납품 거래처 리스트 전체 엑셀 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  if (user.mustChangePassword || !can(user.role, "contact.manage")) return fail(403, "거래처 관리 권한이 없습니다. 관리자에게 요청하세요.");
  const db = getDb();
  const today = todayKst();
  const rows = await db.deliveryContact.findMany({ orderBy: [{ company: "asc" }, { name: "asc" }, { id: "asc" }] });
  const body = await toXlsx(contactSheet(rows, today));
  await db.$transaction((tx) => recordAudit(tx, { actorId: user.id, action: "EXPORT", entity: "Report", entityId: "delivery-contacts", after: { name: "거래처 리스트", rows: rows.length } }));
  return attachment(body, `contacts_${today}`, `거래처리스트_${today}`);
}
