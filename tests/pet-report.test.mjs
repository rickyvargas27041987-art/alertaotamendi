import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { normalizeContact, petValidation, photoPath, petTextSimilarity, cleanPetDescription, acceptedVisualMatches } from "../lib/petReport.mjs";

test("mascotas: foto, descripción, tipo y contacto obligatorios en ambos flujos", () => {
  for (const kind of ["lost", "found"]) {
    assert.equal(petValidation(kind, "Perro marrón mancha blanca", "223 555 1234", true), null);
    assert.ok(petValidation(kind, "perro", "2235551234", true));
    assert.ok(petValidation(kind, "Perro marrón mancha blanca", "", true));
    assert.ok(petValidation(kind, "Perro marrón mancha blanca", "2235551234", false));
  }
  assert.ok(petValidation("other", "Perro marrón mancha blanca", "2235551234", true));
  assert.equal(normalizeContact("+54 (223) 555-1234"), "+542235551234");
  for(const v of ["abc2235551234", "123", "1111111111", null]) assert.equal(normalizeContact(v), null);
});
test("foto: solo rutas firmadas del directorio de fotos de la instancia", () => {
  const base = "https://my.supabase.co";
  const path = "fotos/2027-01-01/12345678-abcd-1234-abcd-123456789abc.jpg";
  const url = base + "/storage/v1/object/public/alertas/" + path;
  assert.equal(photoPath(url, base), path);
  assert.equal(photoPath(url.replace("fotos/", "videos/"), base), null);
  assert.equal(photoPath(url.replace("my.supabase.co", "external.example"), base), null);
  assert.equal(photoPath(url + "?foo=bar", base), null);
});
test("coincidencias: solo IDs reales, confianza acotada y sin duplicación", () => {
  const matches = acceptedVisualMatches([
    { id:1, confidence:.8, reason:"mancha oreja" },
    { id:1, confidence:.9, reason:"duplicado" },
    { id:2, confidence:.6, reason:"débil" },
    { id:3, confidence:.99, reason:"inventado" },
    { id:2, confidence:1.5, reason:"inválido" },
  ], [1,2]);
  assert.deepEqual(matches, [{ id:1, confidence:.8, reason:"mancha oreja" }]);
  assert.ok(petTextSimilarity("Perro marrón collar azul mancha oreja", "Perro marrón collar azul mancha oreja").shared >=3);
  assert.equal(petTextSimilarity("perro perdido", "perro encontrado").shared, 0);
  assert.doesNotMatch(cleanPetDescription("Contacto 223 555 1234"), /223/);
});
test("el contacto se guarda aparte, el panel exige permisos y no se envía a emergencias", () => {
  const source = file => readFileSync(new URL("../"+file, import.meta.url), "utf8");
  const route = source("app/api/reports/route.ts");
  assert.match(route, /petValidation\(body.petKind, description, body.petPhone/);
  assert.match(route, /storage\.storage\.from\("alertas"\)\.info\(path\)/);
  assert.match(route, /petReport: \{ create: \{ kind: body.petKind, phone: phone!/);
  assert.match(route, /if \(isPet\) \{ await evaluatePetMatches\(newReport.id\); return; \}/);
  assert.match(route, /category: \{ not: PET_CATEGORY \}/);
  const panel = source("app/api/admin/mascotas/route.ts");
  assert.match(panel, /actor.role !== "INSTITUTIONAL"/);
  assert.match(panel, /canOperateReport\(actor, match.lost.report\).*canOperateReport\(actor, match.found.report\)/);
  const matcher = source("lib/petMatching.ts");
  assert.doesNotMatch(matcher, /phone: true|phone: source|petPhone/);
  assert.match(matcher, /lostReportId_foundReportId/);
  assert.match(matcher, /status: "pendiente", method: "text"/);
  assert.match(source("prisma/sql/mascotas.sql"), /"PetReport" ENABLE ROW LEVEL SECURITY/);
});
