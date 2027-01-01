import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { approximatePosition, distanceKm, isRecent, publicMarker, latitudeBounds, longitudeBounds } from "../lib/communityMap.mjs";
import { historyPage, splitReports } from "../lib/citizenHistory.mjs";
const now = Date.parse("2027-01-01T12:00:00Z");
const origin = { latitude: -38, longitude: -58 };
const record = { id: 1, category: "Accidente", status: "pendiente", latitude: -38.0014, longitude: -58.0024, createdAt: new Date(now-60_000), description: "private", imageUrl: "private" };
test("mapa civil: solo avisos públicos, activos, cercanos y recientes; sin datos privados", () => {
  assert.deepEqual(publicMarker(record, origin, now), { key: "report-1", category: "Accidente", latitude: -38.001, longitude: -58.002, createdAt: record.createdAt.toISOString() });
  for (const fields of [{ status: "resuelta" }, { status: "descartada" }, { category: "Persona sospechosa" }, { category: "Vehículo sospechoso" }, { latitude: -39 }, { latitude: null }, { createdAt: new Date(now - 30*60_000) }, { createdAt: new Date(now+1000) }]) {
    assert.equal(publicMarker({ ...record, ...fields }, origin, now), null);
  }
  assert.equal(isRecent(new Date(now-29*60_000), now), true);
  assert.equal(isRecent("invalid", now), false);
  assert.ok(distanceKm(origin, { latitude: -38.1, longitude: -58 }) > 5);
});
test("avisos preventivos: al menos tres, activos, último reporte reciente", () => {
  const pattern = { id: 2, status: "pendiente", reportCount: 3, centerLatitude: -38.01, centerLongitude: -58, lastReportAt: new Date(now-1000), summary: "private" };
  assert.equal(publicMarker(pattern, origin, now, true).category, "Aviso preventivo");
  assert.equal(publicMarker({ ...pattern, reportCount: 2 }, origin, now, true), null);
  assert.equal(publicMarker({ ...pattern, lastReportAt: new Date(now-31*60_000) }, origin, now, true), null);
});
test("coordenadas inválidas rechazadas y consultas geográficas acotadas", () => {
  for (const [lat, lon] of [[null, 1], ["-38", -58], [91, 0], [0, 181], [NaN, 0]]) assert.equal(approximatePosition(lat, lon), null);
  assert.ok(latitudeBounds(origin).gte < origin.latitude && latitudeBounds(origin).lte > origin.latitude);
  assert.ok(longitudeBounds(origin).gte < origin.longitude && longitudeBounds(origin).lte > origin.longitude);
  assert.equal(longitudeBounds({latitude:0, longitude:179.99}), undefined);
});
test("historial ordenado, limitado por página y sin descartar registros", () => {
  const reports = Array.from({ length: 15 }, (_, i) => ({ id:i, status:i<14?"resuelta":"pendiente", createdAt:new Date(now+i*1000).toISOString() }));
  const groups = splitReports(reports);
  assert.equal(groups.active.length, 1);
  assert.equal(groups.history.length, 14);
  assert.equal(historyPage(groups.history,1).items[0].id,13);
  assert.equal(historyPage(groups.history,1).items.length,6);
  assert.equal(historyPage(groups.history,99).items.length,2);
  assert.equal(reports.length,15);
});
test("mapa civil separado de controles operativos, recordatorio no bloqueante y marca", () => {
  const source = file => readFileSync(new URL("../"+file, import.meta.url), "utf8");
  const map = source("app/mapa/page.tsx");
  assert.doesNotMatch(map, /MapaAlertas|Mi ubicación|Seleccionar distrito/);
  assert.match(map, /navigator\.geolocation\.getCurrentPosition/);
  assert.match(map, /fetch\("\/api\/community-map"/);
  const home = source("app/page.tsx");
  assert.ok(home.indexOf("NUEVO REPORTE") < home.indexOf("Recordatorio de notificaciones"));
  assert.match(home, /notificationChecked && !notificationsEnabled && !notificationReminderDismissed/);
  assert.match(home, /Ahora no/);
  assert.match(home, /href="https:\/\/rvsdesarrollador\.com"/);
});
