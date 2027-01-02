-- Ejecutar antes del despliegue. Requiere mascotas.sql aplicado.
BEGIN;
CREATE TABLE IF NOT EXISTS "CommunitySearch" (
  "id" TEXT PRIMARY KEY,
  "petReportId" INTEGER UNIQUE REFERENCES "PetReport"("reportId") ON DELETE CASCADE ON UPDATE CASCADE,
  "trackingTargetId" INTEGER UNIQUE REFERENCES "TrackingTarget"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "category" TEXT NOT NULL CHECK ("category" IN ('Mascota perdida','Mascota encontrada','Vehículo buscado','Bicicleta buscada')),
  "title" TEXT NOT NULL,
  "description" TEXT NOT NULL,
  "photo" BYTEA NOT NULL CHECK (octet_length("photo") BETWEEN 4 AND 600000),
  "province" TEXT NOT NULL,
  "district" TEXT NOT NULL,
  "locality" TEXT,
  "centerLatitude" DOUBLE PRECISION NOT NULL,
  "centerLongitude" DOUBLE PRECISION NOT NULL,
  "notificationStartedAt" TIMESTAMP(3),
  "notificationStatus" TEXT NOT NULL DEFAULT 'pending',
  "notificationSent" INTEGER NOT NULL DEFAULT 0,
  "notificationFailed" INTEGER NOT NULL DEFAULT 0,
  "active" BOOLEAN NOT NULL DEFAULT TRUE,
  "publishedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "expiresAt" TIMESTAMP(3) NOT NULL,
  CHECK (num_nonnulls("petReportId", "trackingTargetId") = 1)
);
CREATE INDEX IF NOT EXISTS "CommunitySearch_province_district_active_expiresAt_idx" ON "CommunitySearch"("province","district","active","expiresAt");
CREATE TABLE IF NOT EXISTS "CommunitySearchTip" (
  "id" SERIAL PRIMARY KEY,
  "searchId" TEXT NOT NULL REFERENCES "CommunitySearch"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "description" TEXT NOT NULL,
  "phone" TEXT,
  "reviewed" BOOLEAN NOT NULL DEFAULT FALSE,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS "CommunitySearchTip_searchId_reviewed_createdAt_idx" ON "CommunitySearchTip"("searchId","reviewed","createdAt");
ALTER TABLE "CommunitySearch" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "CommunitySearchTip" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "CommunitySearch", "CommunitySearchTip" FROM anon, authenticated;
-- Una reapertura del seguimiento no vuelve a publicar un aviso retirado.
CREATE OR REPLACE FUNCTION public.otam_unpublish_closed_search() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'TrackingTarget' THEN
    IF NOT NEW.active THEN
      UPDATE "CommunitySearch" SET "active" = FALSE WHERE "trackingTargetId" = NEW.id;
    END IF;
  ELSE
    IF NEW.status NOT IN ('pendiente','en_analisis','verificada') THEN
      UPDATE "CommunitySearch" SET "active" = FALSE WHERE "petReportId" = NEW.id;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS otam_search_close_tracking ON "TrackingTarget";
CREATE TRIGGER otam_search_close_tracking AFTER UPDATE OF "active" ON "TrackingTarget"
FOR EACH ROW EXECUTE FUNCTION public.otam_unpublish_closed_search();
DROP TRIGGER IF EXISTS otam_search_close_pet ON "Report";
CREATE TRIGGER otam_search_close_pet AFTER UPDATE OF "status" ON "Report"
FOR EACH ROW EXECUTE FUNCTION public.otam_unpublish_closed_search();
COMMIT;
