import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit";
import { EXCEL_MAX_LINES, noteFileName } from "@/modules/delivery/lib";
import { noteXlsx } from "@/modules/delivery/io/excel";
import { getNote } from "@/modules/delivery/server/queries";
import { attachment, fail } from "@/modules/delivery/server/http";

/** 납품확인서 1건을 원본 엑셀 양식으로 내려받는다 */
export async function GET(_: Request, { params }: RouteContext<"/api/delivery/[id]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  if (user.mustChangePassword || !can(user.role, "delivery.read")) return fail(403, "납품확인서를 볼 권한이 없습니다. 관리자에게 요청하세요.");
  const { id } = await params;
  const db = getDb();
  const note = /^[0-9a-f-]{36}$/i.test(id) ? await getNote(db, id) : null;
  if (!note) return fail(404, "납품확인서를 찾을 수 없습니다. 이력을 새로 고치세요.");
  if (note.lines.length > EXCEL_MAX_LINES)
    return fail(422, `엑셀 양식은 제품 ${EXCEL_MAX_LINES}줄까지입니다. 이 납품확인서는 ${note.lines.length}줄이라 PDF(인쇄)로 저장하세요.`);
  const body = await noteXlsx(note);
  const name = noteFileName(note.noteDate, note.receiverCompany);
  await db.$transaction((tx) => recordAudit(tx, { actorId: user.id, action: "EXPORT", entity: "DeliveryNote", entityId: id, after: { name } }));
  return attachment(body, `delivery_${note.noteDate}`, name);
}
