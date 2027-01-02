import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
function load(path, imports) {
  const code = ts.transpileModule(source(path), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 } }).outputText;
  const exports = {};
  runInNewContext(code, { exports, require: name => {
    if (!(name in imports)) throw new Error("Unexpected import: " + name);
    return imports[name];
  }, Buffer, Date, process: { env: { OPERATIONAL_CODE_SECRET: "test-only-secret-123456" } }, console });
  return exports;
}
const access = load("lib/operationalAccess.ts", {
  crypto: { createHash, createHmac, randomBytes, timingSafeEqual },
  "next/headers": { cookies: async () => ({ get: () => null }) },
  "@prisma/client": {}, "@/lib/prisma": { prisma: {} },
  "@/lib/centerLicense": { centerLicenseInclude: {}, monitoringHasAccess: owner => !!owner.active && !owner.archivedAt && owner.subscriptionStatus === "ACTIVE" },
});
const zone = { province: "Buenos Aires", district: "General Alvarado", locality: "Comandante Nicanor Otamendi" };
const org = { id: 2, name: "Organismo de prueba", networkId: 1, active: true, type: "FIRE", network: { active: true }, zones: [zone] };
const now = new Date("2027-01-02T15:00:00Z");
const config = { id: 5, centerKey: "organization:2", revision: 1, ownerUser: null, organization: org, rotationStartedAt: new Date(now.getTime() - 1000) };
const session = { config, revision: 1, serviceType: "FIRE", revokedAt: null, expiresAt: new Date(now.getTime() + 60_000) };
test("habilitación y revocación se evalúan igual para ingreso, consulta y aviso", () => {
  assert.equal(access.operationalConfigHasAccess(config, now), true);
  assert.equal(access.operationalSessionHasAccess(session, now), true);
  for (const changed of [
    { ...session, revision: 0 },
    { ...session, expiresAt: now },
    { ...session, revokedAt: now },
    { ...session, serviceType: "POLICE" },
    { ...session, config: { ...config, organization: { ...org, active: false } } },
    { ...session, config: { ...config, organization: { ...org, network: { active: false } } } },
    { ...session, config: { ...config, organization: { ...org, zones: [] } } },
    { ...session, config: { ...config, organization: { ...org, type: "OTHER" } } },
    { ...session, config: { ...config, organization: null } },
  ]) assert.equal(access.operationalSessionHasAccess(changed, now), false);
  assert.equal(access.operationalConfigHasAccess({ ...config, organization: null, centerKey: "user:5", ownerUser: { role: "CENTER_ADMIN", active: true, subscriptionStatus: "SUSPENDED", zones: [zone] } }, now), false);
});
test("códigos de seis dígitos y períodos de doce horas", () => {
  const cfg = { ...config, rotationStartedAt: new Date(Date.now() - 3_600_000) };
  const current = access.operationalCode(cfg);
  assert.match(current.code, /^\d{6}$/);
  assert.equal(current.code, access.operationalCode(cfg).code);
  assert.equal(current.expiresAt.getTime() - cfg.rotationStartedAt.getTime(), 12 * 3600_000);
  assert.equal(access.codesMatch(current.code, current.code), true);
  assert.equal(access.codesMatch(current.code, "invalid"), false);
});
test("las categorías que reciben avisos coinciden con las visibles y respetan la jurisdicción", () => {
  for (const category of ["Delito / Robo", "Accidente", "Incendio", "Persona sospechosa", "Vehículo sospechoso", "Emergencia", "Defensa Civil", "Mascotas perdidas"]) {
    const services = access.servicesForCategory(category);
    for (const service of access.SERVICE_TYPES) assert.equal(services.includes(service), access.categoriesForService(service).includes(category));
  }
  assert.ok(access.servicesForCategory("Incendio").includes("POLICE"));
  assert.ok(!access.servicesForCategory("Delito / Robo").includes("FIRE"));
  const where = access.operationalReportWhere(config, "FIRE", now);
  assert.equal(where.reviewOnly, false);
  assert.equal(where.AND[0].OR[0].locality.equals, zone.locality);
  assert.equal(where.AND[0].OR[0].district.equals, zone.district);
  assert.equal(where.AND[1].category.in.includes("Delito / Robo"), false);
  assert.equal(where.AND[2].status.notIn.includes("descartada"), true);
  assert.equal(where.AND[3].createdAt.gte.getTime(), now.getTime() - 12 * 3600_000);
  assert.equal(access.jurisdictionWhere([]).id, -1);
});
test("intervenciones de dos organismos del mismo servicio son independientes y no retroceden", async () => {
  const rows = new Map(), events = [];
  const key = obj => `${obj.incidentId}:${obj.organizationId}`;
  const responses = {
    upsert: async ({ where, create }) => {
      const k = key(where.incidentId_organizationId);
      if (!rows.has(k)) rows.set(k, { ...create, id: rows.size + 1, receivedAt: null, enRouteAt: null, onSceneAt: null, finishedAt: null, updatedAt: new Date() });
      return rows.get(k);
    },
    updateMany: async ({ where, data }) => {
      const row = rows.get(key(where));
      if (!row || (where.status && !where.status.in.includes(row.status)) || ("receivedAt" in where && row.receivedAt !== null)) return { count: 0 };
      Object.assign(row, data); return { count: 1 };
    },
    findUniqueOrThrow: async ({ where }) => ({ ...rows.get(key(where.incidentId_organizationId)) }),
    findMany: async ({ where }) => [...rows.values()].filter(row => row.organizationId === where.organizationId).map(row => ({ ...row, incident: { reportId: 10 }, organization: { name: "Prueba" } })),
  };
  const db = { operationalIncident: { findFirst: async () => ({ id: 99, networkId: 1, status: "ACTIVE" }) },
    report: { findMany: async () => [{ id: 10, category: "Incendio" }] },
    operationalIncidentResponse: responses,
    $transaction: async fn => fn({ operationalIncidentResponse: responses, operationalIncidentEvent: { create: async event => events.push(event) } }),
  };
  const lib = load("lib/operationalInterventions.ts", {
    "@/lib/prisma": { prisma: db }, "@/lib/operationalAccess": access,
    "@/lib/operationalIncidentBridge": { syncOperationalIncidentFromReport: async () => { throw new Error("unexpected"); } },
  });
  const input = { report: { id: 10 }, organization: org, officerName: "Prueba A", agency: org.name, serviceType: "FIRE" };
  const received = await lib.updateMobileIntervention({ ...input, action: "received" });
  assert.equal(received.status, "received");
  const enRoute = await lib.updateMobileIntervention({ ...input, action: "en_route" });
  assert.equal(enRoute.status, "en_route");
  assert.equal(enRoute.receivedAt.getTime(), received.receivedAt.getTime());
  assert.equal(await lib.updateMobileIntervention({ ...input, action: "received" }), null);
  await lib.updateMobileIntervention({ ...input, action: "en_route" });
  assert.equal(events.length, 2);
  const second = { ...org, id: 3, name: "Otro organismo" };
  await lib.updateMobileIntervention({ ...input, organization: second, officerName: "Prueba B", action: "received" });
  assert.equal((await lib.loadMobileReports(config, "FIRE", org.id, 1))[0].operationalState.status, "en_route");
  assert.equal((await lib.loadMobileReports(config, "FIRE", second.id, 1))[0].operationalState.status, "received");
});
test("lectura y acciones móviles comparten el filtro y el centro consulta el estado por organismo", () => {
  const route = source("app/api/operational/reports/route.ts");
  assert.match(route, /loadMobileReports\(session.config, session.serviceType/);
  assert.match(route, /id: reportId, \.\.\.operationalReportWhere\(session.config, session.serviceType/);
  assert.match(source("app/api/admin/operational-access/route.ts"), /loadMobileReports\(config, service, organization.id, organization.networkId\)/);
  const notifications = source("lib/operationalNotifications.ts");
  assert.equal((notifications.match(/operationalSessionHasAccess\(item.session\)/g) || []).length, 2);
  assert.match(notifications, /servicesForCategory\(report.category\)/);
});
test("el móvil deja de mostrar datos tras rechazo y el centro refresca intervenciones", () => {
  const page = source("app/operativo/page.tsx");
  assert.match(page, /response.status === 401[\s\S]*?clearAccess/);
  assert.match(page, /setSession\(null\); setReports\(\[\]\); setZones\(\[\]\); setSelected\(null\)/);
  assert.match(page, /syncState === "online" && !busy/);
  assert.match(page, /window.setTimeout\(\(\) => clearAccess/);
  assert.match(source("app/components/OperationalAccessPanel.tsx"), /loadOrganization\(selectedOrganizationId\), 15_000/);
});
