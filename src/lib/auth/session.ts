import "server-only";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { isConfigured } from "../config";
import { getDb } from "../db";
import { can, type Permission } from "../permissions";
import { getAuth } from "./auth";

/** 역할과 활성 여부는 세션이 아니라 매 요청 DB에서 읽는다 */
export const getCurrentUser = cache(async () => {
  // headers() 를 먼저 불러야 빌드할 때 동적 화면으로 인식되어 DB·인증 설정 없이도 빌드된다.
  const requestHeaders = await headers();
  if (!isConfigured()) return null;
  const session = await getAuth().api.getSession({ headers: requestHeaders });
  if (!session) return null;
  const user = await getDb().user.findUnique({
    where: { id: session.user.id },
    select: { id: true, name: true, email: true, role: true, isActive: true, mustChangePassword: true },
  });
  return user?.isActive ? { ...user, sessionId: session.session.id } : null;
});

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>;

/** 페이지용. 레이아웃은 화면 이동 때 다시 실행되지 않을 수 있으므로 모든 page.tsx 에서 부른다 */
export async function requirePage(permission: Permission): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (user.mustChangePassword && permission !== "account.self") redirect("/account/password");
  if (!can(user.role, permission)) redirect("/forbidden");
  return user;
}
