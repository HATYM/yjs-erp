CREATE TABLE "RateLimit" (
  "id" UUID NOT NULL,
  "key" TEXT NOT NULL,
  "count" INTEGER NOT NULL,
  "lastRequest" BIGINT NOT NULL,
  CONSTRAINT "RateLimit_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "RateLimit_key_key" ON "RateLimit"("key");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "RateLimit" TO yjs_app;
    -- 사용자는 삭제하지 않고 비활성으로 바꾼다.
    REVOKE DELETE ON "User" FROM yjs_app;
  END IF;
END $$;
