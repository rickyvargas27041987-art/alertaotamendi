import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import ts from "typescript";
import { invoiceDecision, exactCents } from "../lib/centerPaymentRules.mjs";
const transpile = (source) => ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.ESNext } }).outputText;
const dataUrl = (source) => "data:text/javascript;base64," + Buffer.from(source).toString("base64");
const sub = dataUrl(transpile(readFileSync(new URL("../lib/subscription.ts",import.meta.url),"utf8")));
const code = transpile(readFileSync(new URL("../lib/centerLicense.ts",import.meta.url),"utf8"))
  .replaceAll('"./subscription"', JSON.stringify(sub))
  .replaceAll('"./centerZones.mjs"', JSON.stringify(new URL("../lib/centerZones.mjs",import.meta.url).href));
const {centerHasAccess,monitoringHasAccess,eligibleForCenter,extendLicense} = await import(dataUrl(code));
const now = new Date("2027-01-01T00:00:00Z");
const zone = { province:"Buenos Aires",district:"General Alvarado",locality:null };
const local = {...zone,locality:"Miramar"};
const other = {...zone,district:"Balcarce"};
const center = { id:1,name:"Centro de prueba",active:true,subscriptionPlan:"MONTHLY",subscriptionStatus:"ACTIVE",subscriptionEndsAt:new Date("2027-02-01"),zones:[zone] };
const user = {role:"OPERATOR",active:true,subscriptionPlan:"COURTESY",subscriptionStatus:"ACTIVE",zones:[local]};
test("legacy accounts retain existing access without a center",()=>{
  assert.equal(monitoringHasAccess(user,now),true);
  assert.equal(monitoringHasAccess({...user,active:false},now),false);
});
test("a center license applies to linked users without changing their personal plans",()=>{
  const linked = {...user,centerId:1,center};
  assert.equal(monitoringHasAccess(linked,now),true);
  assert.equal(monitoringHasAccess({...linked,active:false},now),false);
  assert.equal(monitoringHasAccess({...linked,center:{...center,active:false}},now),false);
  assert.equal(monitoringHasAccess({...linked,center:null},now),false);
  assert.equal(monitoringHasAccess({...linked,zones:[other]},now),false);
  assert.equal(monitoringHasAccess({...linked,center:{...center,zones:[local]},zones:[zone]},now),false);
});
test("expiry and invalid statuses cannot grant new central access",()=>{
  assert.equal(centerHasAccess(center,new Date("2027-02-01")),false);
  assert.equal(centerHasAccess({...center,subscriptionStatus:"PENDING"},now),false);
  assert.equal(centerHasAccess({...center,subscriptionPlan:"unknown"},now),false);
  assert.equal(centerHasAccess({...center,subscriptionEndsAt:null},now),false);
  assert.equal(centerHasAccess({...center,subscriptionPlan:"COURTESY",subscriptionEndsAt:null},now),true);
});
test("only standalone courtesy or trial users without billing contracts can join",()=>{
  assert.equal(eligibleForCenter(user),true);
  assert.equal(eligibleForCenter({...user,subscriptionPlan:"TRIAL"}),true);
  for (const restriction of [{centerId:2},{role:"ADMIN"},{subscriptionPlan:"MONTHLY"},{mpPreapprovalId:"x"},{customCheckoutState:"CREATING"},{mpLastPaymentId:"paid"},{subscriptionAutoRenew:true}]) {
    assert.equal(eligibleForCenter({...user,...restriction}),false);
  }
});
test("calendar month extensions clamp end-of-month and honor already-paid periods",()=>{
  assert.equal(extendLicense(null,1,new Date("2027-01-31T10:12:00Z")).toISOString(),"2027-02-28T10:12:00.000Z");
  assert.equal(extendLicense(null,12,new Date("2028-02-29T10:12:00Z")).toISOString(),"2029-02-28T10:12:00.000Z");
  assert.equal(extendLicense("2027-03-01",1,now).toISOString(),"2027-04-01T00:00:00.000Z");
});
const invoice = {id:11,preapproval_id:"agreement",currency_id:"ARS",transaction_amount:"200000.50",debit_date:"2027-01-01T10:00:00Z",payment:{id:33,status:"approved",status_detail:"accredited"}};
test("only an accredited invoice for the exact agreement, amount and currency grants time",()=>{
  assert.equal(invoiceDecision(invoice,"agreement",20000050,"MONTHLY").verified,true);
  for (const change of [{preapproval_id:"other"},{currency_id:"USD"},{transaction_amount:"1.00"},{debit_date:"invalid"},{payment:{id:33,status:"pending"}},{payment:{id:33,status:"approved",status_detail:"pending"}},{payment:{status:"approved",status_detail:"accredited"}}]) {
    assert.equal(invoiceDecision({...invoice,...change},"agreement",20000050,"MONTHLY").verified,false);
  }
  assert.equal(exactCents("200000.50"),20000050);
});
test("both notification topics converge on an invoice-keyed persistent ledger",()=>{
  const source=readFileSync(new URL("../lib/centerPayments.ts",import.meta.url),"utf8");
  assert.match(source,/mp-invoice:\$\{invoiceId\}/);
  assert.match(source,/centerId_reference/);
  assert.match(source,/FOR UPDATE/);
  assert.match(source,/handleCenterInvoice\(\{ \.\.\.invoice/);
});

test("legacy authorized debit without accredited payment is not a license",()=>{
  const legacy = {...user,subscriptionPlan:"MONTHLY",subscriptionAutoRenew:true,mpStatus:"authorized",subscriptionEndsAt:new Date("2027-02-01")};
  assert.equal(monitoringHasAccess(legacy,now),false);
  assert.equal(monitoringHasAccess({...legacy,mpLastPaymentAt:now},now),true);
  assert.equal(monitoringHasAccess({...user,subscriptionPlan:"UNKNOWN"},now),false);
});
