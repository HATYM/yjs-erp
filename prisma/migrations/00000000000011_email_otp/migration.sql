-- 메일 OTP 2단계 로그인(Better Auth twoFactor). 모든 직원이 로그인할 때마다 메일로 받은 코드를 입력한다.
ALTER TABLE "User" ADD COLUMN "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT true;
UPDATE "User" SET "twoFactorEnabled" = true;

-- 플러그인이 코드 확인 때 조회하는 표(OTP 만 쓰므로 TOTP 비밀값·백업 코드는 저장하지 않는다)
CREATE TABLE "TwoFactor" (
  "id"                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "secret"                  TEXT NOT NULL,
  "backupCodes"             TEXT NOT NULL,
  "userId"                  UUID NOT NULL REFERENCES "User"("id") ON DELETE CASCADE,
  "verified"                BOOLEAN NOT NULL DEFAULT true,
  "failedVerificationCount" INTEGER NOT NULL DEFAULT 0,
  "lockedUntil"             TIMESTAMPTZ(3)
);
CREATE INDEX "TwoFactor_userId_idx" ON "TwoFactor"("userId");
CREATE INDEX "TwoFactor_secret_idx" ON "TwoFactor"("secret");

GRANT SELECT, INSERT, UPDATE, DELETE ON "TwoFactor" TO yjs_app;
SELECT yjs_app_policies();
