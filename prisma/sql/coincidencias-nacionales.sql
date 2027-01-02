-- Ejecutar una vez antes del despliegue.
BEGIN;
CREATE TABLE IF NOT EXISTS "TrackingScan" (
  "reportId" INTEGER NOT NULL REFERENCES "Report"("id") ON DELETE CASCADE,
  "type" TEXT NOT NULL CHECK ("type" IN ('PERSON','VEHICLE')),
  "maxTargetId" INTEGER NOT NULL,
  "textCursor" INTEGER NOT NULL DEFAULT 0,
  "visualCursor" INTEGER NOT NULL DEFAULT 0,
  "textComplete" BOOLEAN NOT NULL DEFAULT FALSE,
  "status" TEXT NOT NULL DEFAULT 'queued',
  "leaseToken" TEXT,
  "leaseUntil" TIMESTAMP(3),
  "nextAttemptAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "failures" INTEGER NOT NULL DEFAULT 0,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("reportId","type")
);
CREATE INDEX IF NOT EXISTS "TrackingScan_status_nextAttemptAt_leaseUntil_idx"
ON "TrackingScan"("status","nextAttemptAt","leaseUntil");
ALTER TABLE "TrackingScan" ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON "TrackingScan" FROM anon, authenticated;
-- Cada centro confirma recepción de su aviso por separado.
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='TrackingMatch' AND column_name='originSeenAt') THEN
    ALTER TABLE "TrackingMatch" ADD COLUMN "originSeenAt" TIMESTAMP(3), ADD COLUMN "reportSeenAt" TIMESTAMP(3);
    UPDATE "TrackingMatch" SET "originSeenAt"=COALESCE("reviewedAt","updatedAt"),"reportSeenAt"=COALESCE("reviewedAt","updatedAt") WHERE status<>'pendiente';
  END IF;
END;
$$;
-- Integrar también los vehículos agregados desde un reporte (panel anterior).
ALTER TABLE "TrackingTarget" ADD COLUMN IF NOT EXISTS "legacyVehicleWatchId" INTEGER;
CREATE UNIQUE INDEX IF NOT EXISTS "TrackingTarget_legacyVehicleWatchId_key" ON "TrackingTarget"("legacyVehicleWatchId");
INSERT INTO "TrackingTarget" ("legacyVehicleWatchId","type","title","reason","description","imageUrl","province","district","locality","active","createdByName","closedAt","createdAt","updatedAt","vehiclePlate","vehicleMake","vehicleModel","vehicleColor","vehicleType","distinctive")
SELECT w.id,'VEHICLE',COALESCE(NULLIF(concat_ws(' ',w.make,w.model),''),'Vehículo del reporte #'||w."sourceReportId"),
'Seguimiento desde reporte #'||w."sourceReportId",w."visualSummary",w."imageUrl",r.province,r.district,r.locality,w.active,'Centro de monitoreo',CASE WHEN w.active THEN NULL ELSE w."updatedAt" END,w."createdAt",CURRENT_TIMESTAMP,w.plate,w.make,w.model,w.color,w."vehicleType",w.distinctive
FROM "VehicleWatch" w JOIN "Report" r ON r.id=w."sourceReportId"
ON CONFLICT ("legacyVehicleWatchId") DO NOTHING;
-- Conservar las coincidencias históricas y sus estados sin reabrir revisiones.
INSERT INTO "TrackingMatch" ("trackingTargetId","reportId","confidence","reason","status","reportImageUrl","reportCategory","reportProvince","reportDistrict","reportLocality","createdAt","updatedAt","originSeenAt","reportSeenAt")
SELECT t.id,m."reportId",m.confidence,m.reason,m.status,m."imageUrl",r.category,r.province,r.district,r.locality,m."createdAt",m."updatedAt",CASE WHEN m.status<>'pendiente' THEN m."updatedAt" ELSE NULL END,CASE WHEN m.status<>'pendiente' THEN m."updatedAt" ELSE NULL END
FROM "VehicleMatch" m JOIN "TrackingTarget" t ON t."legacyVehicleWatchId"=m."vehicleWatchId" JOIN "Report" r ON r.id=m."reportId"
ON CONFLICT ("trackingTargetId","reportId") DO NOTHING;
CREATE OR REPLACE FUNCTION public.otam_sync_vehicle_watch_target() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth()>1 THEN RETURN NEW; END IF;
  INSERT INTO "TrackingTarget" ("legacyVehicleWatchId","type","title","reason","description","imageUrl","province","district","locality","active","createdByName","closedAt","createdAt","updatedAt","vehiclePlate","vehicleMake","vehicleModel","vehicleColor","vehicleType","distinctive")
  SELECT NEW.id,'VEHICLE',COALESCE(NULLIF(concat_ws(' ',NEW.make,NEW.model),''),'Vehículo del reporte #'||NEW."sourceReportId"),
    'Seguimiento desde reporte #'||NEW."sourceReportId",NEW."visualSummary",NEW."imageUrl",r.province,r.district,r.locality,NEW.active,'Centro de monitoreo',CASE WHEN NEW.active THEN NULL ELSE CURRENT_TIMESTAMP END,NEW."createdAt",CURRENT_TIMESTAMP,NEW.plate,NEW.make,NEW.model,NEW.color,NEW."vehicleType",NEW.distinctive
  FROM "Report" r WHERE r.id=NEW."sourceReportId"
  ON CONFLICT ("legacyVehicleWatchId") DO UPDATE SET active=EXCLUDED.active,"closedAt"=EXCLUDED."closedAt","updatedAt"=CURRENT_TIMESTAMP;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS otam_watch_target_sync ON "VehicleWatch";
CREATE TRIGGER otam_watch_target_sync AFTER INSERT OR UPDATE OF active ON "VehicleWatch"
FOR EACH ROW EXECUTE FUNCTION public.otam_sync_vehicle_watch_target();
CREATE OR REPLACE FUNCTION public.otam_sync_target_vehicle_watch() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF pg_trigger_depth()=1 AND NEW."legacyVehicleWatchId" IS NOT NULL AND OLD.active IS DISTINCT FROM NEW.active THEN
    UPDATE "VehicleWatch" SET active=NEW.active,"updatedAt"=CURRENT_TIMESTAMP WHERE id=NEW."legacyVehicleWatchId";
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS otam_target_watch_sync ON "TrackingTarget";
CREATE TRIGGER otam_target_watch_sync AFTER UPDATE OF active ON "TrackingTarget"
FOR EACH ROW EXECUTE FUNCTION public.otam_sync_target_vehicle_watch();
COMMIT;
