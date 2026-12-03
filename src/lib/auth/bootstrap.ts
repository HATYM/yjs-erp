import { randomBytes } from "node:crypto";
import type { Db } from "../db";
import { BusinessError } from "../errors";
import { createUser } from "./create-user";

/** Supabase Data API 가 쓰는 역할. 이 역할들은 우리 테이블을 읽거나 쓸 수 없어야 한다 */
const EXTERNAL_ROLES = ["anon", "authenticated", "service_role"];

/** 운영 DB의 첫 관리자와 자사 정보를 만든다. 로그인할 수 있는 사용자가 하나라도 있으면 거부한다 */
export async function bootstrapAdmin(db: Db, input: { name: string; email: string; company: string }, externalRoles = EXTERNAL_ROLES) {
  const password = randomBytes(12).toString("base64url");
  await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(718293)`;
    const [grant] = await tx.$queryRaw<{ ok: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app')
         AND coalesce((SELECT has_table_privilege(oid, '"Document"', 'INSERT') AND NOT has_table_privilege(oid, '"AuditLog"', 'DELETE') FROM pg_roles WHERE rolname = 'yjs_app'), false) AS ok`;
    if (!grant?.ok) throw new BusinessError("GRANT", "앱 계정 yjs_app 의 권한이 맞지 않습니다. 역할을 먼저 만든 뒤 마이그레이션을 실행했는지 확인하세요.");
    const exposed = await tx.$queryRaw<{ role: string; name: string }[]>`
      SELECT r.rolname AS role, c.relname AS name FROM pg_roles r CROSS JOIN pg_class c
      WHERE r.rolname = ANY(${externalRoles}) AND c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'v', 'p')
        AND has_table_privilege(r.oid, c.oid, 'SELECT, INSERT, UPDATE, DELETE')`;
    const blocked = await tx.$queryRaw<{ name: string }[]>`
      SELECT c.relname AS name FROM pg_class c
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND c.relrowsecurity
        AND NOT EXISTS (SELECT 1 FROM pg_policies p WHERE p.schemaname = 'public' AND p.tablename = c.relname AND 'yjs_app' = ANY(p.roles))`;
    if (blocked.length) throw new BusinessError("RLS", `행 수준 보안(RLS)이 켜진 테이블에 앱 계정 정책이 없습니다: ${blocked.map((b) => b.name).slice(0, 5).join(", ")}. 마이그레이션을 다시 적용하세요.`);
    if (exposed.length) throw new BusinessError("EXPOSED", `외부 API 역할이 테이블에 접근할 수 있습니다: ${exposed.map((e) => `${e.role}→${e.name}`).slice(0, 5).join(", ")}. docs/DEPLOY.md 의 Data API 항목을 확인하세요.`);
    if (await tx.user.count({ where: { accounts: { some: {} } } })) throw new BusinessError("EXISTS", "이미 사용자가 있습니다. 관리자 화면의 사용자·권한에서 추가하세요.");
    if (!(await tx.company.count())) await tx.company.create({ data: { name: input.company } });
    const user = await createUser(tx, { name: input.name, email: input.email, role: "ADMIN", password });
    await tx.auditLog.create({ data: { actorId: user.id, action: "CREATE", entity: "User", entityId: user.id, after: { name: user.name, email: user.email, role: user.role } } });
  });
  return password;
}
