-- Alerta OTAM: ejecutar una vez antes de desplegar la actualización.
-- Migración aditiva. No cambia ni vincula cuentas o contratos existentes.
BEGIN;
CREATE TABLE IF NOT EXISTS "MonitoringCenter" (
  "id" SERIAL PRIMARY KEY,
  "name" TEXT NOT NULL,
  "billingEmail" TEXT,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "subscriptionPlan" TEXT NOT NULL DEFAULT 'COURTESY',
  "subscriptionStatus" TEXT NOT NULL DEFAULT 'ACTIVE',
  "subscriptionEndsAt" TIMESTAMP(3),
  "monthlyCents" INTEGER CHECK ("monthlyCents" > 0),
  "annualCents" INTEGER CHECK ("annualCents" > 0),
  "mpPreapprovalId" TEXT UNIQUE,
  "mpStatus" TEXT,
  "checkoutState" TEXT,
  "checkoutCents" INTEGER,
  "checkoutPlan" TEXT,
  "checkoutUrl" TEXT,
  "mpLastPaymentAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS "MonitoringCenterZone" (
  "id" SERIAL PRIMARY KEY,
  "centerId" INTEGER NOT NULL REFERENCES "MonitoringCenter"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "province" TEXT NOT NULL,
  "district" TEXT NOT NULL,
  "locality" TEXT
);
CREATE INDEX IF NOT EXISTS "MonitoringCenterZone_centerId_idx" ON "MonitoringCenterZone" ("centerId");
CREATE TABLE IF NOT EXISTS "MonitoringCenterEvent" (
  "id" SERIAL PRIMARY KEY,
  "centerId" INTEGER NOT NULL REFERENCES "MonitoringCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "action" TEXT NOT NULL,
  "details" TEXT,
  "amountCents" INTEGER CHECK ("amountCents" > 0),
  "reference" TEXT,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE ("centerId", "reference")
);
CREATE INDEX IF NOT EXISTS "MonitoringCenterEvent_centerId_createdAt_idx" ON "MonitoringCenterEvent" ("centerId", "createdAt");
ALTER TABLE "MonitoringUser" ADD COLUMN IF NOT EXISTS "centerId" INTEGER REFERENCES "MonitoringCenter"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX IF NOT EXISTS "MonitoringUser_centerId_idx" ON "MonitoringUser" ("centerId");
ALTER TABLE "MonitoringCenter" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MonitoringCenterZone" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "MonitoringCenterEvent" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "MonitoringCenter", "MonitoringCenterZone", "MonitoringCenterEvent" FROM anon, authenticated;
COMMIT;
