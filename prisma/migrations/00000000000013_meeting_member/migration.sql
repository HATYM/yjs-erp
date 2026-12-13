-- 회의록 참석자 체크박스 목록. 회의록에는 이름을 글자로 복사해 저장하므로 목록에서 지워도 지난 회의록은 그대로다.
CREATE TABLE "MeetingMember" (
  "id"        UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name"      TEXT NOT NULL CHECK (btrim("name") <> ''),
  "sortOrder" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX "MeetingMember_name_key" ON "MeetingMember" (lower(btrim("name")));

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MeetingMember" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
