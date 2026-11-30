type Env = Record<string, string | undefined>;
const REQUIRED = ["DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL"] as const;

export const missingConfig = (env: Env = process.env): string[] => REQUIRED.filter((k) => !env[k]);

/** 배포했지만 DB·인증 환경 변수를 아직 넣지 않은 상태인지. 설정 전에는 아무도 로그인한 것으로 보지 않는다 */
export const isConfigured = (env: Env = process.env): boolean => missingConfig(env).length === 0;

/** 설정 전에만 보여 주는 진단. 빠진 변수의 이름과 배포 구분만 담고 값은 담지 않는다 */
export const setupStatus = (env: Env = process.env) => ({
  message: "시스템을 준비하고 있습니다.",
  missing: missingConfig(env),
  environment: env.VERCEL_ENV ?? "local",
  commit: env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) ?? null,
});
