import test from "node:test";
import assert from "node:assert/strict";
import { publicSearchText, publicSearchCard, searchPhoto, searchTownCenter, SEARCH_RADIUS_KM } from "../lib/communitySearch.mjs";
import { distanceKm } from "../lib/communityMap.mjs";
import { readFileSync } from "node:fs";
test("solo descripción pública, no teléfonos, emails ni URLs",()=>{
  assert.equal(publicSearchText("  Bicicleta roja  ",3,70),"Bicicleta roja");
  for (const input of ["Llamar 223 555 1234","mail@example.org","https://example.org","www.example.org"]) assert.equal(publicSearchText(input,3,70),null);
});
test("la galería no serializa coordenadas, fuente interna, contacto ni foto original",()=>{
  const row={id:"x",category:"Mascota perdida",title:"Perro",description:"Color blanco",locality:"Localidad",district:"Partido",publishedAt:"2027-01-01",expiresAt:"2027-01-15",centerLatitude:1,centerLongitude:2,photo:Buffer.from("secret"),petReportId:12,phone:"private",imageUrl:"private"};
  assert.deepEqual(Object.keys(publicSearchCard(row)),["id","category","title","description","locality","district","publishedAt","expiresAt"]);
});
test("5 km de radio (10 de diámetro), no 10 km de radio",()=>{
  assert.equal(SEARCH_RADIUS_KM,5);
  const center={latitude:0,longitude:0};
  assert.ok(distanceKm(center,{latitude:0.044,longitude:0})<SEARCH_RADIUS_KM);
  assert.ok(distanceKm(center,{latitude:0.046,longitude:0})>SEARCH_RADIUS_KM);
});
test("centro de localidad solo con coincidencia de jurisdicción inequívoca",()=>{
  const town={nombre:"Villa Única",provincia:"Buenos Aires",municipio:"Partido",departamento:"Partido",lat:-38,lon:-58};
  assert.deepEqual(searchTownCenter({province:"Buenos Aires",district:"Partido",locality:"Villa Unica"},[town]),{latitude:-38,longitude:-58});
  assert.equal(searchTownCenter({province:"Buenos Aires",district:"otro",locality:"Villa Unica"},[town]),null);
  assert.equal(searchTownCenter({province:"Buenos Aires",district:"Partido",locality:null},[town]),null);
});
test("foto JPEG y límite de bytes",()=>{
  assert.ok(searchPhoto(Buffer.from([255,216,255,217]).toString("base64")));
  assert.equal(searchPhoto("not a photo"),null);
  assert.equal(searchPhoto(Buffer.alloc(600001).toString("base64")),null);
});
test("aprobación explícita, fuentes activas, envío no duplicado y retiro automático",()=>{
  const read=p=>readFileSync(new URL("../"+p,import.meta.url),"utf8");
  const admin=read("app/api/admin/buscados/route.ts"), push=read("lib/communitySearchPush.ts"), pub=read("lib/communitySearchServer.ts"), sql=read("prisma/sql/buscados.sql");
  assert.match(admin,/body\.approved !== true/);
  assert.match(admin,/searchManager\(actor\)/);
  assert.match(push,/notificationStartedAt: null/);
  assert.match(push,/distanceKm\(origin, t\) <= SEARCH_RADIUS_KM/);
  assert.match(pub,/type: "VEHICLE"/);
  assert.match(pub,/expiresAt: \{ gt: new Date\(\) \}/);
  assert.match(sql,/ENABLE ROW LEVEL SECURITY/);
  assert.match(sql,/SET "active" = FALSE/);
});
