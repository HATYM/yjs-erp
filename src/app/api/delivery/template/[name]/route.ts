import { toXlsx } from "@/io/xlsx";
import { getCurrentUser } from "@/lib/auth/session";
import { todayKst } from "@/lib/clock";
import { can, type Permission } from "@/lib/permissions";
import { contactTemplate, lineTemplate, productTemplate } from "@/modules/delivery/io/excel";
import { attachment, fail } from "@/modules/delivery/server/http";

/** 납품확인서 엑셀 등록 양식(빈 양식, 데이터 없음) */
const TEMPLATES: Record<string, { permission: Permission; sheet: typeof productTemplate; ascii: string; file: string }> = {
  products: { permission: "product.manage", sheet: productTemplate, ascii: "product_template", file: "품목등록양식" },
  lines: { permission: "delivery.write", sheet: lineTemplate, ascii: "delivery_lines_template", file: "납품품목양식" },
  contacts: { permission: "contact.manage", sheet: contactTemplate, ascii: "contact_template", file: "거래처등록양식" },
};

export async function GET(_request: Request, { params }: RouteContext<"/api/delivery/template/[name]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  const t = TEMPLATES[(await params).name];
  if (!t) return fail(404, "없는 양식입니다.");
  if (user.mustChangePassword || !can(user.role, t.permission)) return fail(403, "이 양식으로 등록할 권한이 없습니다. 관리자에게 요청하세요.");
  const today = todayKst();
  return attachment(await toXlsx(t.sheet(today)), `${t.ascii}_${today}`, `${t.file}_${today}`);
}
