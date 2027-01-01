import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const page = source("app/page.tsx");
const css = source("app/globals.css");

test("el envío permanece separado del contenido desplazable y contempla teclado y área segura", () => {
  const form = page.slice(page.indexOf('{mainView === "formulario" && selected && ('));
  assert.match(form, /citizen-report-body/);
  assert.ok(form.indexOf('citizen-report-actions') > form.indexOf('citizen-report-body'));
  assert.match(form, /citizen-report-actions[\s\S]*?onClick=\{\(\) => void sendReport\(\)\}/);
  assert.match(css, /\.citizen-report-shell\s*\{[^}]*position: fixed[^}]*flex-direction: column/);
  assert.match(css, /\.citizen-report-body\s*\{[^}]*min-height: 0[^}]*overflow-y: auto/);
  assert.match(css, /\.citizen-report-actions\s*\{[^}]*flex: none[^}]*safe-area-inset-bottom/);
  assert.match(page, /window\.visualViewport/);
  assert.match(css, /\.citizen-report-send\s*\{[^}]*min-height: 48px/);
});

test("se evita el doble envío mientras se confirma la ubicación o se sube evidencia", () => {
  const send = page.slice(page.indexOf("  async function sendReport()"), page.indexOf("  const selectedCategory"));
  assert.match(send, /if \(sendingRef\.current\) return/);
  assert.ok(send.indexOf("sendingRef.current = true") < send.indexOf("await getReportPosition()"));
  assert.ok(send.indexOf("await getReportPosition()") < send.indexOf('fetch("/api/reports"'));
  assert.match(send, /finally\s*\{\s*sendingRef.current = false/);
  assert.match(send, /!response.ok \|\| !data.success \|\| !data.report\?\.id/);
  assert.match(page, /if \(reportPositionPending\.current\) return reportPositionPending\.current/);
  assert.match(page, /Date.now\(\) - cached.timestamp <= 60_000/);
});

test("adjuntar es opcional, se puede quitar evidencia y se confirma el reporte arriba", () => {
  for (const control of ["Quitar foto", "Quitar video", "Quitar audio"]) assert.ok(page.includes(control));
  assert.match(page, /const imageUrl = photo \? await uploadMedia\(photo, "fotos"\) : null/);
  const categoryView = page.slice(page.indexOf('{mainView === "alertas" && ('), page.indexOf('{mainView === "formulario" && selected && ('));
  assert.ok(categoryView.indexOf('role="status"') < categoryView.indexOf('categories.filter'));
  assert.match(page, /Reporte recibido, no se pudo guardar el número/);
  assert.match(page, /void getLocation\(\)/);
});

test("no se promocionan instalaciones por localidad y los accesos existentes conservan su ID", () => {
  assert.doesNotMatch(page, /Instalar para mi localidad|href="\/instalar"/);
  assert.match(source("app/instalar/page.tsx"), /redirect\("\/"\)/);
  assert.match(source("app/instalar/[id]/page.tsx"), /return <Home \/>/);
  const local = source("lib/localInstallation.ts");
  assert.match(local, /function installationName\(_name: string\)\s*\{\s*return BRAND_NAME/);
  assert.match(local, /id: base/);
  assert.match(local, /start_url: `\$\{base\}\?abrir=1`/);
});
