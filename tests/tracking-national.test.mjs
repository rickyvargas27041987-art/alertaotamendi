import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { zoneIncludes, isCrossJurisdiction, exactPlateInText, validVisualResults } from "../lib/trackingNational.mjs";
const source={province:"Buenos Aires",district:"General Alvarado",locality:"Comandante Nicanor Otamendi"};
const report={province:"Córdoba",district:"Capital",locality:"Córdoba"};
test("interjurisdiccional: centro de origen y centro del reporte, no terceros",()=>{
  const unrelated={province:"Santa Fe",district:"Rosario",locality:null};
  for(const zone of [source,report]) assert.ok(zoneIncludes(zone,source)||zoneIncludes(zone,report));
  assert.equal(zoneIncludes(unrelated,source)||zoneIncludes(unrelated,report),false);
  assert.equal(isCrossJurisdiction(source,report),true);
  assert.equal(isCrossJurisdiction(source,{...source,locality:null}),false);
  assert.equal(isCrossJurisdiction(source,{...source,locality:"Miramar"}),true);
});
test("patente con separadores, no coincidencia de subcadenas",()=>{
  assert.ok(exactPlateInText("Lo vi con patente AB 123 CD.", "AB123CD"));
  assert.ok(exactPlateInText("Patente ABC-123", "ABC123"));
  assert.equal(exactPlateInText("patente XAB123CDY","AB123CD"),false);
  assert.equal(exactPlateInText("El número 12345","12345"),false);
});
test("resultado de IA válido, no identidad facial, no IDs inventados",()=>{
  const items=[{targetId:1,confidence:.9,reason:"Campera y mochila similares"},{targetId:1,confidence:.99,reason:"Ropa"},{targetId:2,confidence:.99,reason:"Rostro similar"},{targetId:3,confidence:.7,reason:"Campera"},{targetId:8,confidence:.9,reason:"Mochila"}];
  assert.deepEqual(validVisualResults(items,[1,2,3],"PERSON").map(m=>m.targetId),[1]);
  assert.deepEqual(validVisualResults([{targetId:1,confidence:2,reason:"Vehículo"}],[1]),[]);
});
test("cola persistente sin límite total ni geografía y no reabre revisiones",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const match=read("lib/trackingMatcher.ts"),api=read("app/api/admin/tracking-matches/route.ts"),dash=read("app/admin/page.tsx");
  assert.match(match,/maxTargetId: upper.id/);
  assert.match(match,/gt:job.visualCursor/);
  assert.match(match,/gt:cursor/);
  assert.match(match,/visualCursor:batch.at\(-1\)/);
  assert.match(match,/skipDuplicates:true/);
  assert.match(match,/status:"pendiente",confidence:/);
  assert.match(api,/OR:\[\{trackingTargetId:\{in:ownerIds\}\},\.\.\.zones\]/);
  assert.match(api,/if\(!ownsTarget&&!ownsReport\)return/);
  assert.match(api,/reportImageUrl:ownsReport\?/);
  assert.match(dash,/nationalMatchCount > 0/);
  assert.match(api,/originSeenAt:null/);
  assert.match(api,/reportSeenAt:null/);
  assert.match(read("prisma/sql/coincidencias-nacionales.sql"),/ENABLE ROW LEVEL SECURITY/);
});
