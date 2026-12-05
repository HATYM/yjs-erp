import { randomUUID } from "node:crypto";
import { toXlsx } from "@/io/xlsx";
import { getCurrentUser } from "@/lib/auth/session";
import { isDateString, todayKst } from "@/lib/clock";
import { getDb } from "@/lib/db";
import { can } from "@/lib/permissions";
import { recordAudit } from "@/modules/audit";
import { FILTERS, one, parseBookFilter, TERMS, uuidOrEmpty, type DocKind } from "@/modules/ledger/lib";
import { combinedSheet, documentSheet, statementSheet } from "@/modules/ledger/io/reports";
import { listDocuments } from "@/modules/ledger/server/queries";
import { getCombinedStatement, getStatement } from "@/modules/ledger/server/statement";
import { formatBizNo, getPartner } from "@/modules/partners";

const MAX_ROWS = 20_000;
const fail = (status: number, message: string) => new Response(message, { status, headers: { "content-type": "text/plain; charset=utf-8" } });

export async function GET(request: Request, { params }: RouteContext<"/api/export/[report]">) {
  const user = await getCurrentUser();
  if (!user) return fail(401, "로그인이 필요합니다. 다시 로그인하세요.");
  if (user.mustChangePassword || !can(user.role, "export.read")) return fail(403, "엑셀을 내려받을 권한이 없습니다. 관리자에게 요청하세요.");

  const { report } = await params;
  const query = Object.fromEntries(new URL(request.url).searchParams);
  const db = getDb();
  const today = todayKst();
  let spec, name: string;
  if (report === "ar" || report === "ap") {
    const kind: DocKind = report === "ar" ? "SALES" : "PURCHASE";
    const f = { ...parseBookFilter(query, isDateString), page: 1 };
    const list = await listDocuments(db, kind, f, today, MAX_ROWS);
    if (list.count > MAX_ROWS) return fail(413, `전표가 ${list.count}건이라 한 번에 내려받을 수 없습니다. 기간을 나눠 ${MAX_ROWS}건 이하로 줄이세요.`);
    const partner = f.partner ? await getPartner(db, f.partner) : null;
    const conditions = [f.status !== "all" && FILTERS.find(([k]) => k === f.status)?.[1], partner?.name, (f.from || f.to) && `${f.from || "처음"} ~ ${f.to || "오늘"}`, f.q && `검색 "${f.q}"`].filter(Boolean).join(", ");
    spec = documentSheet(kind, list.rows, today, conditions);
    name = `${TERMS[kind].title}_${today}`;
  } else if (report === "ledger") {
    const wanted = one(query.kind);
    const kind: DocKind = wanted === "PURCHASE" ? "PURCHASE" : "SALES";
    const partner = await getPartner(db, uuidOrEmpty(query.partner) || randomUUID());
    if (!partner) return fail(404, "거래처를 찾을 수 없습니다. 목록에서 다시 선택하세요.");
    const [from, to] = [query.from, query.to].map((v) => (v && isDateString(v) ? v : ""));
    const period = from || to ? `${from || "처음"} ~ ${to || "오늘"}` : "전체";
    if (wanted === "ALL") {
      const c = await getCombinedStatement(db, partner.id, from, to);
      if (c.rows.length > MAX_ROWS) return fail(413, "내역이 너무 많습니다. 기간을 나눠 내려받으세요.");
      spec = combinedSheet({ name: partner.name, bizNo: formatBizNo(partner.bizNo) }, c, period, today);
      name = `거래처원장_${partner.name}_${today}`;
    } else {
      const s = await getStatement(db, partner.id, kind, from, to);
      if (s.rows.length > MAX_ROWS) return fail(413, "내역이 너무 많습니다. 기간을 나눠 내려받으세요.");
      spec = statementSheet(kind, { name: partner.name, bizNo: formatBizNo(partner.bizNo) }, s, period, today);
      name = `${TERMS[kind].title}원장_${partner.name}_${today}`;
    }
  } else return fail(404, "없는 보고서입니다.");

  const body = await toXlsx(spec);
  await db.$transaction((tx) => recordAudit(tx, { actorId: user.id, action: "EXPORT", entity: "Report", entityId: report, after: { name, rows: spec.rows.length, query } }));
  return new Response(body, {
    headers: {
      "content-type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "content-disposition": `attachment; filename="${report}_${today}.xlsx"; filename*=UTF-8''${encodeURIComponent(name.replace(/[\\/:*?"<>|]/g, "_")).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}.xlsx`,
      "cache-control": "no-store",
    },
  });
}
