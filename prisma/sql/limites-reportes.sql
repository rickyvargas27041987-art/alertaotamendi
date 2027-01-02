-- Ejecutar antes del despliegue. No borra reportes existentes.
BEGIN;
ALTER TABLE public."Report" ADD COLUMN IF NOT EXISTS "reviewOnly" BOOLEAN NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS public."RequestRateLimit" (
  "key" TEXT PRIMARY KEY,
  "count" INTEGER NOT NULL DEFAULT 1,
  "windowStart" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "updatedAt" TIMESTAMP(3) NOT NULL
);
CREATE INDEX IF NOT EXISTS "RequestRateLimit_expiresAt_idx" ON public."RequestRateLimit" ("expiresAt");
ALTER TABLE public."RequestRateLimit" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."RequestRateLimit" FROM anon, authenticated;
COMMIT;
