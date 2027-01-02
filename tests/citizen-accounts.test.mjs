import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { normalizeEmail,validOtp,citizenWriteDecision,citizenQuotaKey } from "../lib/citizenAccountPolicy.mjs";
import { installationHistoryKey,newGuestHistoryKey } from "../lib/citizenHistoryOwner.mjs";
import { quotaKeys } from "../lib/citizenReportQuota.mjs";
const source = path => readFile(new URL("../"+path,import.meta.url),"utf8");
test("verified email and exact OTP input",()=>{
 assert.equal(normalizeEmail(" Vecino@Correo.com "),"vecino@correo.com");
 for(const bad of ["a@","a@b","a\n@b.com",null,"a@@b.com"]) assert.equal(normalizeEmail(bad),null);
 assert.equal(validOtp("012345"),true);
 for(const bad of [123456,"12345","1234567","12a456"])assert.equal(validOtp(bad),false);
});
test("rollout never requires sign-in in OFF or OPTIONAL; required gate and suspension",()=>{
 for(const mode of ["OFF","OPTIONAL"]) assert.equal(citizenWriteDecision(mode,false).allowed,true);
 assert.equal(citizenWriteDecision("REQUIRED",false).code,"ACCOUNT_REQUIRED");
 assert.equal(citizenWriteDecision("REQUIRED",true).allowed,true);
 assert.equal(citizenWriteDecision("REQUIRED",true,true).code,"ACCOUNT_SUSPENDED");
});
test("account quota shared across installations; guests remain separate",()=>{
 const now=new Date("2027-01-02T12:00:00Z");
 assert.deepEqual(quotaKeys(citizenQuotaKey("account-A","device-X"),now),quotaKeys(citizenQuotaKey("account-A","device-Y"),now));
 assert.notEqual(citizenQuotaKey("account-A","device-X"),citizenQuotaKey("account-B","device-X"));
 assert.notEqual(citizenQuotaKey(null,"device-X"),citizenQuotaKey(null,"device-Y"));
});
test("history key is not a network address; unknown devices cannot share a history",()=>{
 assert.equal(installationHistoryKey(null,"secret"),null);
 assert.equal(installationHistoryKey("10.0.0.1","secret"),null);
 const a=installationHistoryKey("installation_12345678","secret");
 assert.equal(a,installationHistoryKey("installation_12345678","secret"));
 assert.notEqual(a,installationHistoryKey("installation_98765432","secret"));
 assert.notEqual(newGuestHistoryKey(null,"secret"),newGuestHistoryKey(null,"secret"));
});
test("server checks account policy at durable creation, not just at UI",async()=>{
 const reports=await source("app/api/reports/route.ts");
 assert.match(reports,/lockCitizenWrite\(tx\)/);
 assert.match(reports,/citizenQuotaKey\(access\.account\?\.id, identity\.id\)/);
 assert.match(reports,/tx\.citizenReportOwner\.create/);
 const tips=await source("app/api/buscados/route.ts");
 assert.match(tips,/lockCitizenWrite\(tx\)/);
 assert.match(tips,/tx\.citizenTipOwner\.create/);
 const media=await source("app/api/media/upload-url/route.ts");
 assert.match(media,/citizenDenied\(access\)/);
});
test("new account history isolated; only unowned historical statuses are accepted by ID",async()=>{
 const history=await source("app/api/reports/mine/route.ts");
 assert.match(history,/citizenOwner: \{ citizenId: access\.account\.id \}/);
 assert.match(history,/citizenOwner: \{ citizenId: null, installationKey: historyKey \}/);
 assert.match(history,/id: \{ in: ids \}, citizenOwner: null/);
 assert.doesNotMatch(history,/description: true|imageUrl: true|latitude: true|email: true/);
});
test("verified Supabase session only; opaque cookie; national admin only",async()=>{
 const route=await source("app/api/cuenta/route.ts");
 assert.match(route,/auth\.verifyOtp/);
 assert.match(route,/data\.user\?\.email_confirmed_at/);
 const auth=await source("lib/citizenAuth.ts");
 assert.match(auth,/httpOnly: true/);
 assert.match(auth,/randomBytes\(32\)/);
 assert.match(auth,/tokenHash: hash\(token\)/);
 const admin=await source("app/api/admin/cuentas-ciudadanas/route.ts");
 assert.equal([...admin.matchAll(/actor\?\.role !== "ADMIN"/g)].length,2);
 assert.match(admin,/citizenSession\.deleteMany/);
});
