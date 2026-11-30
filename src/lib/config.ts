/** 배포했지만 DB·인증 환경 변수를 아직 넣지 않은 상태인지. 설정 전에는 아무도 로그인한 것으로 보지 않는다 */
export const isConfigured = (env: Record<string, string | undefined> = process.env): boolean =>
  Boolean(env.DATABASE_URL && env.BETTER_AUTH_SECRET && env.BETTER_AUTH_URL);
