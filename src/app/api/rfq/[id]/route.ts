import { getCurrentUser } from "@/lib/auth/session";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit";
import { attachment, fail } from "@/modules/delivery/server/http";
import { rfqFileName } from "@/modules/rfq/lib";
import { rfqWorkbook } from "@/modules/rfq/io/document";
import { rfqDocBase } from "@/modules/rfq/server/services";

/** 업체에 첨부하는 견적요청서 엑셀을 미리 내려받는다. ?lang=en 이면 해외 업체용 영어 양식 */
export async function GET(request: Request, { params }: RouteContext<"/api/rfq/[id]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  if (user.mustChangePassword || !can(user.role, "rfq.read")) return fail(403, "견적요청을 볼 권한이 없습니다. 관리자에게 요청하세요.");
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail(404, "견적요청을 찾을 수 없습니다. 목록을 새로 고치세요.");
  const db = getDb();
  const base = await rfqDocBase(db, id, user.id).catch(() => null);
  if (!base) return fail(404, "견적요청을 찾을 수 없습니다. 목록을 새로 고치세요.");
  const language = new URL(request.url).searchParams.get("lang") === "en" ? "en" : "ko";
  const body = await rfqWorkbook({ ...base, partnerName: "", language });
  const name = `${rfqFileName(base.rfqNo, base.title)}${language === "en" ? " (EN)" : ""}`;
  await db.$transaction((tx) => recordAudit(tx, { actorId: user.id, action: "EXPORT", entity: "Rfq", entityId: id, after: { name } }));
  return attachment(new Uint8Array(body), `rfq_${base.rfqNo.replace("#", "_")}`, name);
}
