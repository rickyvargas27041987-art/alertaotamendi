import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {reportPriority} from "../lib/monitorReliability.mjs";
const source=file=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
test("Disturbio appears within the existing report card and preserves the category identifier",()=>{
  const app=source("app/page.tsx");
  assert.match(app,/title: "Delito \/ Robo", label: "Hurto \/ Robo \/ Disturbio"/);
  assert.match(app,/peleas o disturbios/);
  assert.match(app,/navigation.openView\("formulario", category.title\)/);
  assert.equal(reportPriority({category:"Delito / Robo",aiPriority:"low"}),"critical");
  assert.match(source("app/api/reports/route.ts"),/"Delito \/ Robo"/);
});
test("civil history, center, maps and notifications use the same visible label",()=>{
  for(const file of ["app/mis-reportes/page.tsx","app/admin/page.tsx","app/admin/mapa-grande/page.tsx","app/components/CommunityMapLeaflet.tsx","app/components/MapaAlertasLeaflet.tsx","app/operativo/page.tsx","app/api/reports/route.ts","lib/operationalNotifications.ts"])
    assert.ok(source(file).includes("Hurto / Robo / Disturbio"),file);
});
test("AI distinguishes disturbances without assuming theft or changing the internal category",()=>{
  const ai=source("app/api/ai/analyze-report/route.ts");
  assert.match(ai,/No supongas una sustracción cuando solo se describe una pelea/);
  assert.match(ai,/Conservá la categoría interna "Delito \/ Robo"/);
});
