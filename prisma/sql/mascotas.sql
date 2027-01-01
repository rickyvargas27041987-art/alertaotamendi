-- Ejecutar una sola vez en el SQL Editor de la base de Alerta OTAM, antes de desplegar.
BEGIN;
CREATE TABLE IF NOT EXISTS "PetReport" (
  "reportId" INTEGER PRIMARY KEY REFERENCES "Report"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('lost', 'found')),
  "phone" TEXT NOT NULL,
  "lastScanAt" TIMESTAMP(3)
);
CREATE INDEX IF NOT EXISTS "PetReport_kind_idx" ON "PetReport"("kind");
CREATE TABLE IF NOT EXISTS "PetMatch" (
  "id" SERIAL PRIMARY KEY,
  "lostReportId" INTEGER NOT NULL REFERENCES "PetReport"("reportId") ON DELETE CASCADE ON UPDATE CASCADE,
  "foundReportId" INTEGER NOT NULL REFERENCES "PetReport"("reportId") ON DELETE CASCADE ON UPDATE CASCADE,
  "confidence" DOUBLE PRECISION NOT NULL CHECK ("confidence" >= 0 AND "confidence" <= 1),
  "reason" TEXT NOT NULL,
  "method" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pendiente',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "PetMatch_lostReportId_foundReportId_key" UNIQUE ("lostReportId", "foundReportId")
);
CREATE INDEX IF NOT EXISTS "PetMatch_foundReportId_idx" ON "PetMatch"("foundReportId");
CREATE INDEX IF NOT EXISTS "PetMatch_status_idx" ON "PetMatch"("status");
ALTER TABLE "PetReport" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "PetMatch" ENABLE ROW LEVEL SECURITY;
COMMIT;
