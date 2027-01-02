import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
const desk = source("app/admin/page.tsx");
const nav = desk.slice(desk.indexOf('<nav id="monitor-navigation"'), desk.indexOf("</nav>", desk.indexOf('<nav id="monitor-navigation"')));
test("El menú conserva todos los accesos previos y ofrece accesos directos de análisis", () => {
  for (const route of ["mapa-grande","seguimientos","buscados","mascotas","coincidencias","cuentas-ciudadanas","centros","usuarios"]) assert.ok(nav.includes('/admin/' + route), route);
  assert.match(nav, /<OperationalNetworkPanel\s*\/>/);
  assert.match(nav, /<OperationalAccessPanel\s*\/>/);
  for (const tab of ["historial","estadisticas","zonas"]) assert.ok(nav.includes('openHistory("' + tab + '")'));
  assert.match(nav, /setPatternsOpen\(true\)/);
  assert.match(nav, /onClick=\{handleLogout\}/);
});
test("Navegación respeta autorización previa de roles y se puede ocultar sin desmontar el mapa", () => {
  assert.match(nav, /currentUser\?\.role === "ADMIN" && <div className="monitor-menu-group">/);
  assert.match(nav, /!isInstitutional && <a href="\/admin\/seguimientos"/);
  assert.match(nav, /!isInstitutional && <button type="button" onClick=\{\(\) => setPatternsOpen\(true\)/);
  assert.match(nav, /hidden=\{!navigationOpen\}/);
  assert.match(desk, /aria-controls="monitor-navigation"/);
  assert.ok(desk.indexOf("<MapaAlertas\n") > desk.indexOf("</nav>"));
  assert.match(source("app/globals.css"), /\.monitor-navigation\[hidden\] \{ display: none; \}/);
});
test("Al abrir perímetros sin alertas se informa el estado; cerrar no cambia el reporte", () => {
  const panel = source("app/components/PersonPatternAlerts.tsx");
  assert.match(panel, /if \(!open && \(loading \|\| !alert \|\| loadFailed\)\) return null/);
  assert.match(panel, /No hay perímetros pendientes de revisión/);
  assert.match(panel, /alerts\.find\(item => item\.mapActive === true && !dismissed\.includes\(item\.id\)\)/);
  const close = panel.slice(panel.indexOf("function closePanel()"), panel.indexOf("function openReport("));
  assert.doesNotMatch(close, /changeStatus|fetch\(/);
  assert.match(panel, /onOpenReport\(reportId\)/);
});
test("La ausencia de incidentes exige sincronización confirmada", () => {
  assert.match(desk, /connection === "online" \? "✓ No hay alertas de atención inmediata\." : "No se puede confirmar el estado actual de las alertas\."/);
  assert.match(desk, /Sin actualización reciente/);
  assert.match(desk, /setSyncIssue\(""\)/);
});
