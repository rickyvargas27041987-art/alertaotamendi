-- Additive migration; this does not delete any report or storage object.
BEGIN;
CREATE TABLE IF NOT EXISTS "ReportMediaCleanup" (
  "id" SERIAL PRIMARY KEY,
  "reportId" INTEGER NOT NULL,
  "path" TEXT NOT NULL UNIQUE,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "completedAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "ReportMediaCleanup_reportId_status_idx" ON "ReportMediaCleanup" ("reportId", "status");
ALTER TABLE "ReportMediaCleanup" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE "ReportMediaCleanup" FROM anon, authenticated;
COMMIT;
