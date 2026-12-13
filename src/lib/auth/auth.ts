import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError } from "better-auth/api";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { AsyncLocalStorage } from "node:async_hooks";
import { getDb, type Db } from "../db";
import { otpMail, sendMail } from "../mail";

export const PASSWORD_MIN = 10;
export const PASSWORD_MAX = 128;
/** 메일 인증 코드 유효 시간(분) */
export const OTP_MINUTES = 5;

/** 인증 코드 메일 발송 실패를 /api/auth 응답으로 알리기 위한 요청별 상태(플러그인은 발송 오류를 기록만 한다) */
export const otpRequest = new AsyncLocalStorage<{ mailError?: string }>();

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
      customRules: {
        "/sign-in/email": { window: 60, max: 10 },
        "/two-factor/send-otp": { window: 60, max: 10 }, // 사무실은 같은 IP: 로그인과 같은 한도
        "/two-factor/verify-otp": { window: 60, max: 20 },
      },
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
    plugins: [
      // 모든 직원(User.twoFactorEnabled 기본 true): 비밀번호 다음에 메일로 받은 6자리 코드를 입력한다.
      // 신뢰 기기(trustDevice)는 /api/auth 에서 막아 로그인할 때마다 코드를 받는다.
      twoFactor({
        twoFactorCookieMaxAge: 10 * 60,
        otpOptions: {
          storeOTP: "hashed",
          period: OTP_MINUTES,
          allowedAttempts: 5,
          sendOTP: async ({ user, otp }) => {
            try {
              await sendMail({ to: user.email, ...otpMail(otp, OTP_MINUTES) });
            } catch (e) {
              const state = otpRequest.getStore();
              if (state) state.mailError = e instanceof Error ? e.message : String(e);
              throw e;
            }
          },
        },
      }),
      nextCookies(),
    ],
  });
}

const store = globalThis as unknown as { yjsAuth?: ReturnType<typeof createAuth> };
export const getAuth = () => (store.yjsAuth ??= createAuth(getDb()));
