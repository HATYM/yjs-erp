import { toXlsx } from "@/io/xlsx";
import { getCurrentUser } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit";
import { productSheet } from "@/modules/delivery/io/excel";
import { attachment, fail } from "@/modules/delivery/server/http";

/** 품목 리스트 전체 엑셀 */
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  if (user.mustChangePassword || !can(user.role, "product.manage")) return fail(403, "품목 관리 권한이 없습니다. 관리자에게 요청하세요.");
  const db = getDb();
  const today = todayKst();
  const rows = await db.product.findMany({ orderBy: [{ pn: "asc" }, { id: "asc" }] });
  const body = await toXlsx(productSheet(rows, today));
  await db.$transaction((tx) => recordAudit(tx, { actorId: user.id, action: "EXPORT", entity: "Report", entityId: "products", after: { name: "품목 리스트", rows: rows.length } }));
  return attachment(body, `products_${today}`, `품목리스트_${today}`);
}
