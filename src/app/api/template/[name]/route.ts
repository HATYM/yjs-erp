import { toXlsx } from "@/io/xlsx";
import { getCurrentUser } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can, type Permission } from "@/lib/permissions";
import type { DocKind } from "@/modules/ledger/lib";
import { templateSheets } from "@/modules/ledger/io/imports";
import { listPartnerRefs } from "@/modules/ledger/server/import";

/** 엑셀 일괄 등록 양식. 거래 데이터는 없고 거래처 목록만 들어간다 */
const TEMPLATES: Record<string, { type: "documents" | "payments"; kind: DocKind; permission: Permission; file: string }> = {
  ar: { type: "documents", kind: "SALES", permission: "document.create.SALES", file: "매출등록양식" },
  ap: { type: "documents", kind: "PURCHASE", permission: "document.create.PURCHASE", file: "매입등록양식" },
  receipts: { type: "payments", kind: "SALES", permission: "payment.write", file: "수금등록양식" },
  disbursements: { type: "payments", kind: "PURCHASE", permission: "payment.write", file: "지급등록양식" },
};
const fail = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(_request: Request, { params }: RouteContext<"/api/template/[name]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  const t = TEMPLATES[(await params).name];
  if (!t) return fail(404, "없는 양식입니다.");
  if (user.mustChangePassword || !can(user.role, t.permission)) return fail(403, "이 양식으로 등록할 권한이 없습니다. 관리자에게 요청하세요.");
  const today = todayKst();
  const body = await toXlsx(templateSheets(t.type, t.kind, await listPartnerRefs(getDb()), today));
  return new Response(body, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="template_${today}.xlsx"; filename*=UTF-8''${encodeURIComponent(`${t.file}_${today}`)}.xlsx`,
      "cache-control": "no-store",
    },
  });
}
