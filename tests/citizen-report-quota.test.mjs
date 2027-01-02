import test from "node:test";
import assert from "node:assert/strict";
import { quotaDecision, quotaKeys, quotaIdentity, QUOTA_COOKIE } from "../lib/citizenReportQuota.mjs";
test("two normal reports per day, five per calendar month", () => {
  assert.equal(quotaDecision(0,0,"Mascotas perdidas").allowed,true);
  assert.equal(quotaDecision(1,4,"Defensa Civil").allowed,true);
  assert.equal(quotaDecision(2,2,"Mascotas perdidas").allowed,false);
  assert.equal(quotaDecision(0,5,"Persona sospechosa").allowed,false);
  assert.equal(quotaDecision(1,5,"Vehículo sospechoso").monthlyRemaining,0);
});
test("urgent exceptions are review-only after either limit", () => {
  for (const category of ["Delito / Robo","Emergencia","Incendio","Accidente"]) {
    assert.equal(quotaDecision(1,4,category).reviewOnly,false);
    assert.equal(quotaDecision(2,3,category).reviewOnly,true);
    assert.equal(quotaDecision(0,5,category).reviewOnly,true);
    assert.equal(quotaDecision(2,5,category).allowed,true);
  }
});
test("calendar keys use Argentina midnight and month boundary", () => {
  const a=quotaKeys("x",new Date("2027-01-01T02:59:59Z"));
  const b=quotaKeys("x",new Date("2027-01-01T03:00:00Z"));
  assert.match(a.dayKey,/2026-12-31$/);
  assert.match(b.dayKey,/2027-01-01$/);
  assert.notEqual(a.monthKey,b.monthKey);
  const c=quotaKeys("x",new Date("2027-01-02T03:00:00Z"));
  assert.equal(b.monthKey,c.monthKey);
  assert.notEqual(b.dayKey,c.dayKey);
});
test("signed cookie survives changing installation ID; forgery ignored", () => {
  const req = headers => new Request("https://example.com",{headers});
  const a=quotaIdentity(req({}),"installation_abc_123","secret");
  const b=quotaIdentity(req({cookie: QUOTA_COOKIE+"="+a.token}),"installation_other_123","secret");
  assert.equal(a.id,b.id);
  assert.notEqual(a.id,quotaIdentity(req({cookie: QUOTA_COOKIE+"="+a.token.slice(0,-2)+"zz"}),"installation_other_123","secret").id);
  assert.equal(a.id,quotaIdentity(req({}),"installation_abc_123","secret").id);
});
