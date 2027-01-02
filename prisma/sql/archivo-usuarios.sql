-- Archivo seguro de usuarios administrativos. No cambia cuentas existentes.
BEGIN;
ALTER TABLE "MonitoringUser" ADD COLUMN IF NOT EXISTS "archivedAt" TIMESTAMP(3);
CREATE INDEX IF NOT EXISTS "MonitoringUser_archivedAt_idx" ON "MonitoringUser" ("archivedAt");
COMMIT;
