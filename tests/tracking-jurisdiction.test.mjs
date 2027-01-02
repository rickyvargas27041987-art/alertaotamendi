import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { canonicalJurisdiction, missingJurisdiction } from "../lib/reportJurisdiction.mjs";
const source = p => readFileSync(new URL("../"+p,import.meta.url),"utf8");
const catalog = [
 {provincia:"Buenos Aires",municipio:"General Alvarado",nombre:"Comandante Nicanor Otamendi"},
 {provincia:"Buenos Aires",municipio:"General Alvarado",nombre:"Miramar"},
 {provincia:"Córdoba",departamento:"Colón",nombre:"Miramar"},
];
test("Las jurisdicciones de seguimiento se normalizan al catálogo sin mezclar homónimos",()=>{
 assert.deepEqual(canonicalJurisdiction({province:"buenos aires",district:"general alvarado",locality:"Miramar"},catalog),{province:"Buenos Aires",district:"General Alvarado",locality:"Miramar"});
 assert.equal(canonicalJurisdiction({province:"Buenos Aires",district:"Colón",locality:"Miramar"},catalog),null);
 assert.deepEqual(canonicalJurisdiction({province:"Buenos Aires",district:"General Alvarado"},catalog),{province:"Buenos Aires",district:"General Alvarado",locality:null});
 assert.equal(canonicalJurisdiction({province:"Buenos Aires",district:"General Alvarado",locality:"Inexistente"},catalog).locality,null);
});
test("Los dos formularios usan selectores dependientes y el servidor rechaza localidades ajenas al partido",()=>{
 const page=source("app/admin/seguimientos/page.tsx"), api=source("app/api/admin/tracking-targets/route.ts");
 for(const label of ["Provincia","Partido o departamento","Localidad","Localidad opcional"]) assert.ok(page.includes('<select aria-label="'+label+'"'));
 assert.match(page,/province: e\.target\.value, district: "", locality: ""/);
 assert.match(page,/district: e\.target\.value, locality: ""/);
 assert.match(page,/!validSelection/);
 assert.match(api,/canonicalJurisdiction\(requestedZone, localidadesArgentina\)/);
 assert.match(api,/requestedZone\.locality && !zone\.locality/);
 assert.match(api,/actorAllowsZone\(actor, province, district, locality\)/);
});
test("La recuperación mantiene la revisión histórica visible y prioriza los registros no descartados",()=>{
 const desk=source("app/admin/page.tsx");
 assert.match(desk,/totals\.activeUnassigned > 0 \? "⚠ Sin jurisdicción activa" : "Sin jurisdicción · revisión"/);
 assert.match(desk,/unassignedDiscarded: reports\.filter/);
 assert.match(desk,/Number\(b\.status!=="descartada"\)-Number\(a\.status!=="descartada"\)/);
 assert.equal(missingJurisdiction({province:"Buenos Aires",district:"General Alvarado",locality:null}),false);
});
test("La georreferencia usa el recurso oficial v2.0 y no estima localidad por distancia",()=>{
 const code=source("lib/jurisdiction.ts");
 assert.match(code,/georef\/api\/v2\.0\/ubicacion/);
 assert.match(code,/name\(location\?\.municipio\?\.nombre\) \?\? name\(location\?\.departamento\?\.nombre\)/);
 assert.doesNotMatch(code.replace(/\/\/[^\n]*$/gm,""),/centroide|Math\.sqrt|nearest/i);
});
