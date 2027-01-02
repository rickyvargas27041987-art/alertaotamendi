-- Ejecutar después de limites-reportes.sql y antes del despliegue.
BEGIN;
CREATE TABLE IF NOT EXISTS public."CitizenAccessConfig" (
  "id" INTEGER PRIMARY KEY DEFAULT 1 CHECK ("id" = 1),
  "mode" TEXT NOT NULL DEFAULT 'OFF' CHECK ("mode" IN ('OFF','OPTIONAL','REQUIRED')),
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
INSERT INTO public."CitizenAccessConfig" ("id","mode") VALUES (1,'OFF') ON CONFLICT ("id") DO NOTHING;
CREATE TABLE IF NOT EXISTS public."CitizenAccount" (
  "id" UUID PRIMARY KEY,
  "authUserId" UUID NOT NULL UNIQUE,
  "email" TEXT NOT NULL UNIQUE,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "verifiedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "lastLoginAt" TIMESTAMP(3),
  "suspendedAt" TIMESTAMP(3)
);
CREATE TABLE IF NOT EXISTS public."CitizenSession" (
  "tokenHash" TEXT PRIMARY KEY,
  "citizenId" UUID NOT NULL REFERENCES public."CitizenAccount"("id") ON DELETE CASCADE,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "CitizenSession_citizenId_idx" ON public."CitizenSession"("citizenId");
CREATE INDEX IF NOT EXISTS "CitizenSession_expiresAt_idx" ON public."CitizenSession"("expiresAt");
CREATE TABLE IF NOT EXISTS public."CitizenReportOwner" (
  "reportId" INTEGER PRIMARY KEY REFERENCES public."Report"("id") ON DELETE CASCADE,
  "citizenId" UUID REFERENCES public."CitizenAccount"("id") ON DELETE RESTRICT,
  "installationKey" TEXT,
  CHECK (("citizenId" IS NOT NULL AND "installationKey" IS NULL) OR
         ("citizenId" IS NULL AND "installationKey" IS NOT NULL))
);
CREATE INDEX IF NOT EXISTS "CitizenReportOwner_citizenId_idx" ON public."CitizenReportOwner"("citizenId");
CREATE INDEX IF NOT EXISTS "CitizenReportOwner_installationKey_idx" ON public."CitizenReportOwner"("installationKey");
CREATE TABLE IF NOT EXISTS public."CitizenTipOwner" (
  "tipId" INTEGER PRIMARY KEY REFERENCES public."CommunitySearchTip"("id") ON DELETE CASCADE,
  "citizenId" UUID NOT NULL REFERENCES public."CitizenAccount"("id") ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS "CitizenTipOwner_citizenId_idx" ON public."CitizenTipOwner"("citizenId");
ALTER TABLE public."CitizenAccessConfig" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CitizenAccount" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CitizenSession" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CitizenReportOwner" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."CitizenTipOwner" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public."CitizenAccessConfig",public."CitizenAccount",public."CitizenSession",public."CitizenReportOwner",public."CitizenTipOwner" FROM anon, authenticated;
COMMIT;
