import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { connectionStatus, needsReview, reconcileAlerts, reportPriority } from "../lib/monitorReliability.mjs";

const report = (id, category, aiPriority, status = "pendiente", acknowledgedAt = null) =>
  ({ id, category, aiPriority, status, acknowledgedAt, createdAt: new Date(1000 * id).toISOString() });

test("IA no puede bajar la prioridad de emergencias, robos, incendios o accidentes", () => {
  for (const category of ["Emergencia", "Delito / Robo"]) assert.equal(reportPriority(report(1, category, "low")), "critical");
  for (const category of ["Incendio", "Accidente"]) assert.equal(reportPriority(report(1, category, "low")), "high");
  assert.equal(reportPriority(report(1, "Incendio", "critical")), "critical");
  assert.equal(reportPriority(report(1, "Persona sospechosa", "medium")), "medium");
  assert.equal(reportPriority(report(1, "Persona sospechosa", "garbage")), "low");
});

test("una alerta normal más reciente no desplaza dos incidentes importantes simultáneos", () => {
  const incoming = [report(3, "Persona sospechosa", "low"), report(2, "Incendio", "low"), report(1, "Emergencia", "low")];
  assert.deepEqual(reconcileAlerts(incoming, new Map(), []).queue, [1, 2]);
});

test("cerrar aviso no confirma atención; la cola restante no vuelve a duplicar avisos", () => {
  const incoming = [report(1, "Emergencia", "low"), report(2, "Accidente", "low")];
  const first = reconcileAlerts(incoming, new Map(), []);
  assert.deepEqual(reconcileAlerts(incoming, first.next, [2]).queue, [2]);
  assert.equal(needsReview(incoming[0]), true);
  assert.deepEqual(reconcileAlerts(incoming, new Map(), []).queue, [1, 2]);
});

test("confirmación persistente y alertas cerradas eliminan avisos; elevaciones se notifican", () => {
  const initial = [report(1, "Persona sospechosa", "low"), report(2, "Emergencia", "low")];
  const first = reconcileAlerts(initial, new Map(), []);
  const updated = [report(1, "Persona sospechosa", "high"), report(2, "Emergencia", "low", "pendiente", new Date())];
  assert.deepEqual(reconcileAlerts(updated, first.next, first.queue).queue, [1]);
  assert.equal(needsReview(report(3, "Emergencia", "critical", "resuelta")), false);
  assert.equal(needsReview(report(4, "Emergencia", "critical", "verificada")), false);
});

test("conexión desconocida, caída, datos antiguos y recuperación", () => {
  assert.equal(connectionStatus(null, false, 0), "connecting");
  assert.equal(connectionStatus(1000, true, 2000), "offline");
  assert.equal(connectionStatus(1000, false, 17000), "offline");
  assert.equal(connectionStatus(17000, false, 17500), "online");
});

const source = p => readFileSync(new URL("../" + p, import.meta.url), "utf8");
test("solo monitoreo autenticado y protección de categoría de cambios de estado", () => {
  const code = source("app/api/reports/route.ts");
  assert.match(code, /if \(!actor && monitor\)/);
  assert.match(code, /status: 401/);
  assert.match(code, /category: true, province: true, district: true, locality: true, status: true/);
  for (const file of ["app/admin/page.tsx", "app/admin/mapa-grande/page.tsx"]) {
    assert.match(source(file), /api\/reports\?monitor=1/);
    assert.match(source(file), /AbortSignal.timeout\(12000\)/);
  }
});
test("asignación y auditoría tienen una transacción y control de escrituras simultáneas", () => {
  for (const path of ["app/api/admin/report-operations/route.ts", "app/api/reports/route.ts"]) {
    const code = source(path);
    assert.match(code, /\$transaction\(async tx/);
    assert.match(code, /tx.report.updateMany/);
    assert.match(code, /changed.count !== 1/);
    assert.match(code, /tx.auditLog.create/);
  }
});
test("renovación solo si la sesión sigue válida y la cuenta habilitada, sin cambiar suscripciones", () => {
  const code = source("lib/monitorAuth.ts");
  assert.match(code, /session.expiresAt <= new Date\(\) \|\| !session.user.active/);
  assert.ok(code.indexOf("if (!subscriptionHasAccess(session.user)) return null") < code.indexOf("await prisma.monitorSession.updateMany"));
  assert.match(code, /expiresAt: \{ gt: now \}/);
  assert.match(code, /RENEW_BEFORE_MS = SESSION_MS \/ 2/);
  assert.match(source("app/api/admin/me/route.ts"), /getMonitorActor\(true\)/);
  assert.match(source("app/admin/layout.tsx"), /<MonitorSession>\{children\}<\/MonitorSession>/);
  assert.match(source("app/components/MonitorSession.tsx"), /5 \* 60 \* 1000/);
});
