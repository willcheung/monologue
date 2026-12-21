-- Additive expected-schedule, silence-watch, and morning-email delivery fields.
ALTER TABLE "Agent" ADD COLUMN "expectedEveryHours" INTEGER;
ALTER TABLE "Agent" ADD COLUMN "expectedByHour" INTEGER;
ALTER TABLE "Agent" ADD COLUMN "graceMinutes" INTEGER NOT NULL DEFAULT 60;
ALTER TABLE "Agent" ADD COLUMN "watchTimeZone" TEXT;
ALTER TABLE "Agent" ADD COLUMN "silencedAt" DATETIME;
ALTER TABLE "WorkspaceReportSettings" ADD COLUMN "lastSentAt" DATETIME;
