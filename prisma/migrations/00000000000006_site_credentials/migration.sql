CREATE TABLE "SiteCredential" (
  "id" UUID NOT NULL,
  "siteName" TEXT NOT NULL,
  "url" TEXT NOT NULL DEFAULT '',
  "username" TEXT NOT NULL DEFAULT '',
  "passwordEnc" TEXT NOT NULL,
  "recordDate" DATE NOT NULL,
  "note1" TEXT NOT NULL DEFAULT '',
  "note2" TEXT NOT NULL DEFAULT '',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdBy" UUID NOT NULL,
  "updatedBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  "deletedAt" TIMESTAMPTZ(3),
  CONSTRAINT "SiteCredential_pkey" PRIMARY KEY ("id"),
  CONSTRAINT site_name CHECK (btrim("siteName") <> ''),
  -- 평문이 실수로 들어가지 않도록 암호문 형식만 허용한다
  CONSTRAINT site_password_enc CHECK ("passwordEnc" ~ '^v1\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$'),
  CONSTRAINT site_url CHECK ("url" = '' OR "url" ~* '^https?://')
);
CREATE INDEX "SiteCredential_siteName_idx" ON "SiteCredential"("siteName");

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "SiteCredential" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
