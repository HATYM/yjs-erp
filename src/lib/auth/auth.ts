import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { getDb, type Db } from "../db";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;

export function createAuth(db: Db) {
  const secret = process.env.BETTER_AUTH_SECRET;
  const baseURL = process.env.BETTER_AUTH_URL;
  if (!secret || secret.length < 32 || !baseURL)
    throw new Error("BETTER_AUTH_SECRET(32자 이상)과 BETTER_AUTH_URL 이 필요합니다. 개발 환경에서는 npm run dev:users 를 실행하세요.");
  return betterAuth({
    secret,
    baseURL,
    telemetry: { enabled: false },
    database: prismaAdapter(db, { provider: "postgresql" }),
    advanced: { database: { generateId: "uuid" } },
    emailAndPassword: {
      enabled: true,
      disableSignUp: true, // 계정은 관리자만 만든다
      minPasswordLength: PASSWORD_MIN,
      maxPasswordLength: PASSWORD_MAX,
    },
    // 쿠키 캐시를 쓰지 않아 세션 삭제·비활성이 바로 반영된다.
    session: { expiresIn: 60 * 60 * 12, updateAge: 60 * 60 },
    rateLimit: {
      enabled: true,
      storage: "database",
      window: 60,
      max: 120,
      customRules: { "/sign-in/email": { window: 60, max: 10 } },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session) => {
            const user = await db.user.findUnique({ where: { id: session.userId }, select: { isActive: true } });
            if (!user?.isActive) throw new APIError("FORBIDDEN", { message: "사용이 중지된 계정입니다." });
          },
        },
      },
    },
    plugins: [nextCookies()],
  });
}

const store = globalThis as unknown as { yjsAuth?: ReturnType<typeof createAuth> };
export const getAuth = () => (store.yjsAuth ??= createAuth(getDb()));
