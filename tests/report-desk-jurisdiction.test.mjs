import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { isImmediateReport, isOlderVerified, compareImmediate } from "../lib/reportDesk.mjs";
import { canonicalJurisdiction, missingJurisdiction, sameKnownJurisdiction, validReportCoordinates } from "../lib/reportJurisdiction.mjs";
const now=Date.parse("2027-01-01T00:00:00Z");
const report={id:1,status:"verificada",category:"Vehículo sospechoso",createdAt:"2026-09-01T00:00:00Z"};
test("old verified normal reports leave immediate attention but remain accessible",()=>{
  assert.equal(isImmediateReport(report,now),false);
  assert.equal(isOlderVerified(report,now),true);
  assert.equal(isImmediateReport({...report,createdAt:"2026-12-31T00:01:00Z"},now),true);
  assert.equal(isImmediateReport({...report,status:"resuelta"},now),false);
  assert.equal(isImmediateReport({...report,status:"descartada"},now),false);
});
test("unclosed high/critical and all pending investigations never silently expire",()=>{
  for(const category of ["Emergencia","Incendio","Delito / Robo","Accidente"]) assert.equal(isImmediateReport({...report,category},now),true);
  for(const status of ["pendiente","en_analisis"]) assert.equal(isImmediateReport({...report,status},now),true);
  assert.equal(isImmediateReport({...report,aiPriority:"high"},now),true);
  assert.equal(isImmediateReport({...report,createdAt:"bad date"},now),true);
  assert.ok(compareImmediate({...report,category:"Incendio"},{...report,status:"pendiente"})<0);
});
const catalog=[
  {provincia:"Buenos Aires",municipio:"General Alvarado",departamento:"General Alvarado",nombre:"Comandante Nicanor Otamendi"},
  {provincia:"Buenos Aires",municipio:"General Alvarado",departamento:"General Alvarado",nombre:"Miramar"},
  {provincia:"Buenos Aires",municipio:"Balcarce",departamento:"Balcarce",nombre:"Balcarce"},
];
const zone={province:"Buenos Aires",district:"General Alvarado",locality:"Miramar"};
test("validates official names without guessing an unconfirmed locality",()=>{
  assert.deepEqual(canonicalJurisdiction({...zone,province:"buenos aires",district:"general alvarado"},catalog),zone);
  assert.deepEqual(canonicalJurisdiction({...zone,locality:"Balcarce"},catalog),{...zone,locality:null});
  assert.equal(canonicalJurisdiction({...zone,district:"unknown"},catalog),null);
  assert.equal(missingJurisdiction({...zone,locality:null}),false);
  assert.equal(missingJurisdiction({...zone,district:" "}),true);
  assert.equal(sameKnownJurisdiction({...zone,locality:null},zone),true);
  assert.equal(sameKnownJurisdiction({...zone,district:"Balcarce"},zone),false);
});
test("no location is inferred from invalid or absent coordinates",()=>{
  assert.equal(validReportCoordinates({latitude:0,longitude:0}),true);
  for(const item of [{latitude:null,longitude:0},{latitude:0,longitude:180.1},{latitude:NaN,longitude:0}]) assert.equal(validReportCoordinates(item),false);
});
test("admin repair has a bounded batch, transaction and audit, without status change or push replay",()=>{
  const src=readFileSync(new URL("../app/api/admin/report-jurisdiction/route.ts",import.meta.url),"utf8");
  assert.match(src,/actor\?\.role !== "ADMIN"/);
  assert.match(src,/body\.ids\.length>5/);
  assert.match(src,/FOR UPDATE/);
  assert.match(src,/REPORT_JURISDICTION_ASSIGNED/);
  assert.match(src,/trackingMatch\.updateMany/);
  assert.doesNotMatch(src,/notifyNearbyReport|notifyOperationalResponders|status:"pendiente"/);
  const ingest=readFileSync(new URL("../app/api/reports/route.ts",import.meta.url),"utf8");
  assert.match(ingest,/where: \{ id: newReport.id, province: null, district: null, locality: null \}/);
});
test("seven-day archive is a view, not a destructive status transition",async()=>{
  const {isArchivedReport,isRetentionCandidate}=await import("../lib/reportDesk.mjs");
  assert.equal(isArchivedReport(report,now),true);
  assert.equal(isArchivedReport({...report,createdAt:"2026-12-29T00:00:00Z"},now),false);
  assert.equal(isRetentionCandidate(report,now),false);
  assert.equal(isRetentionCandidate({...report,status:"resuelta"},now),true);
  assert.equal(isRetentionCandidate({...report,status:"resuelta",resolvedAt:"2026-12-31T00:00:00Z"},now),false);
  assert.equal(isRetentionCandidate({...report,status:"descartada",category:"Emergencia"},now),true);
  assert.equal(isRetentionCandidate({...report,status:"resuelta",category:"Emergencia"},now),false);
  assert.equal(isRetentionCandidate({...report,status:"pendiente"},now),false);
});
test("media cleanup only touches app-owned paths and rejects other buckets, hosts, and legacy names",async()=>{
  const {ownedMediaPath}=await import("../lib/reportMediaRetention.mjs");
  const base="https://example.supabase.co",path="fotos/2026-10-01/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee.jpg";
  const url=base+"/storage/v1/object/public/alertas/"+path;
  assert.equal(ownedMediaPath(url,base),path);
  for(const value of [url+"?v=1",url.replace("alertas","other"),url.replace("example","different"),url.replace("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee","legacy"),"https://other.test/a.jpg"]) assert.equal(ownedMediaPath(value,base),null);
});
test("cleanup explicitly authorizes files and keeps case-linked media, queues failures, and never deletes report records",()=>{
  const src=readFileSync(new URL("../app/api/admin/report-retention/route.ts",import.meta.url),"utf8");
  assert.match(src,/actor\?\.role!=="ADMIN"/);
  assert.match(src,/body.confirmed!==true/);
  assert.match(src,/body.fingerprint!==fingerprint/);
  assert.match(src,/hasCaseLinks/);
  for(const table of ["petReport","operationalIncident","vehicleWatch","trackingMatch","personPatternAlert","trackingTarget","trackingScan"]) assert.ok(src.includes("db."+table+".count"));
  assert.match(src,/reportMediaCleanup.create/);
  assert.match(src,/imageUrl:null,videoUrl:null,audioUrl:null/);
  assert.match(src,/storage.remove/);
  assert.doesNotMatch(src,/report\.delete/);
  const ingest=readFileSync(new URL("../app/api/reports/route.ts",import.meta.url),"utf8");
  assert.match(ingest,/pg_advisory_xact_lock/);
  assert.match(ingest,/reportMediaCleanup.count/);
});
