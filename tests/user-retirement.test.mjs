import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
const compile = file => ts.transpileModule(readFileSync(new URL(file, import.meta.url), "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const url = source => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const centerLicense = url(compile("../lib/centerLicense.ts")
  .replaceAll('"./subscription"', JSON.stringify(url(compile("../lib/subscription.ts"))))
  .replaceAll('"./centerZones.mjs"', JSON.stringify(new URL("../lib/centerZones.mjs", import.meta.url).href)));
const { retirementBlock, retirementDisposition } = await import(url(compile("../lib/userRetirement.ts").replaceAll('"./centerLicense"', JSON.stringify(centerLicense))));
const { monitoringHasAccess, eligibleForCenter } = await import(centerLicense);
const now = new Date("2027-01-01T00:00:00Z");
const user = { id: 3, username: "prueba", role: "OPERATOR", active: true, subscriptionPlan: "COURTESY", subscriptionStatus: "ACTIVE" };
test("protect the national admin and own account", () => {
  assert.ok(retirementBlock({...user, role:"ADMIN", active:false}, null, now));
  assert.ok(retirementBlock({...user, active:false}, user.id, now));
});
test("block effective access; permit suspended and expired accounts", () => {
  assert.ok(retirementBlock(user, null, now));
  assert.equal(retirementBlock({...user, active:false}, null, now), null);
  assert.equal(retirementBlock({...user, subscriptionPlan:"TRIAL", subscriptionEndsAt:"2026-01-01"}, null, now), null);
});
test("do not retire unresolved individual payment contracts", () => {
  for (const field of ["mpPreapprovalId", "mpPlanId", "mpStatus", "customCheckoutState", "customCheckoutUrl"]) {
    assert.ok(retirementBlock({...user, active:false, [field]:"present"}, null, now));
  }
});
test("preserve operational history and center associations; delete unused tests", () => {
  assert.equal(retirementDisposition(user, { assignedReports:0, auditLogs:0 }), "deleted");
  for (const field of ["assignedReports", "auditLogs", "operationalMemberships", "operationalCodeConfig"]) assert.equal(retirementDisposition(user, {[field]:1}), "archived");
  assert.equal(retirementDisposition({...user, centerId:2}, {}), "archived");
  assert.equal(retirementDisposition({...user, mpLastPaymentId:"paid"}, {}), "archived");
});
test("archived account cannot regain access or join a center", () => {
  const archived = {...user, archivedAt:now};
  assert.equal(monitoringHasAccess(archived, now), false);
  assert.equal(eligibleForCenter(archived), false);
  assert.ok(retirementBlock(archived, null, now));
});
test("retirement uses admin-only transaction, confirmation and audit; restores suspended", () => {
  const source = readFileSync(new URL("../app/api/admin/users/route.ts", import.meta.url), "utf8");
  const del = source.split("export async function DELETE")[1];
  assert.match(del, /requireAdmin\(\)/);
  assert.match(del, /confirmedUsername/);
  assert.match(del, /FOR UPDATE/);
  assert.match(del, /USER_DELETED.*USER_ARCHIVED/);
  assert.match(del, /monitorSession.deleteMany/);
  assert.doesNotMatch(del, /report.delete/i);
  assert.match(source, /archivedAt: null, active: false/);
});
