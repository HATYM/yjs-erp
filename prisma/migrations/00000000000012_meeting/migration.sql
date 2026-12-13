-- 내부 회의록(주간·월간·분기·연간·수시). 삭제는 soft delete("deletedAt"), 할 일은 회의록 수정 때 통째로 바꾼다.
CREATE TABLE "Meeting" (
  "id" UUID NOT NULL,
  "meetingDate" DATE NOT NULL,
  "startTime" TEXT NOT NULL DEFAULT '',
  "endTime" TEXT NOT NULL DEFAULT '',
  "kind" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "place" TEXT NOT NULL DEFAULT '',
  "title" TEXT NOT NULL,
  "attendees" TEXT NOT NULL DEFAULT '',
  "agenda" TEXT NOT NULL DEFAULT '',
  "discussion" TEXT NOT NULL DEFAULT '',
  "decisions" TEXT NOT NULL DEFAULT '',
  "nextDate" DATE,
  "nextNote" TEXT NOT NULL DEFAULT '',
  "remark" TEXT NOT NULL DEFAULT '',
  "version" INTEGER NOT NULL DEFAULT 1,
  "createdBy" UUID NOT NULL,
  "updatedBy" UUID NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  "deletedAt" TIMESTAMPTZ(3),
  CONSTRAINT "Meeting_pkey" PRIMARY KEY ("id"),
  CONSTRAINT meeting_method CHECK ("method" IN ('대면', '화상', '전화')),
  CONSTRAINT meeting_kind CHECK ("kind" IN ('주간', '월간', '분기', '연간', '수시')),
  CONSTRAINT meeting_title CHECK (btrim("title") <> ''),
  CONSTRAINT meeting_time CHECK (("startTime" = '' OR "startTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$') AND ("endTime" = '' OR "endTime" ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'))
);
CREATE INDEX "Meeting_meetingDate_idx" ON "Meeting"("meetingDate");
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_createdBy_fkey" FOREIGN KEY ("createdBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "Meeting" ADD CONSTRAINT "Meeting_updatedBy_fkey" FOREIGN KEY ("updatedBy") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE "MeetingTask" (
  "id" UUID NOT NULL,
  "meetingId" UUID NOT NULL,
  "seq" INTEGER NOT NULL,
  "content" TEXT NOT NULL,
  "owner" TEXT NOT NULL DEFAULT '',
  "dueDate" DATE,
  "done" BOOLEAN NOT NULL DEFAULT false,
  CONSTRAINT "MeetingTask_pkey" PRIMARY KEY ("id"),
  CONSTRAINT meeting_task_content CHECK (btrim("content") <> '')
);
CREATE UNIQUE INDEX "MeetingTask_meetingId_seq_key" ON "MeetingTask"("meetingId", "seq");
ALTER TABLE "MeetingTask" ADD CONSTRAINT "MeetingTask_meetingId_fkey" FOREIGN KEY ("meetingId") REFERENCES "Meeting"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'yjs_app') THEN
    GRANT SELECT, INSERT, UPDATE ON "Meeting" TO yjs_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON "MeetingTask" TO yjs_app;
  END IF;
END $$;

SELECT yjs_app_policies();
