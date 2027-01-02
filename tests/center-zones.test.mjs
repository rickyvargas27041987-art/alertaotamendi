import test from "node:test";
import assert from "node:assert/strict";
import { coversZones, zoneCovers, parseZones, organizationZones } from "../lib/centerZones.mjs";
const district = {province:"Buenos Aires", district:"General Alvarado", locality:null};
const miramar = {...district, locality:"Miramar"};
const otam = {...district, locality:"Comandante Nicanor Otamendi"};
const other = {...district, district:"Balcarce", locality:null};
const catalog = [miramar, otam].map(z => ({provincia:z.province, municipio:z.district, departamento:z.district, nombre:z.locality}));
test("district covers its localities, not another district", () => {
  assert.equal(zoneCovers(district, miramar), true);
  assert.equal(zoneCovers(district, other), false);
  assert.equal(zoneCovers(miramar, district), false);
  assert.equal(zoneCovers(miramar, otam), false);
});
test("all organization zones must be covered", () => {
  assert.equal(coversZones([miramar], [miramar,otam]), false);
  assert.equal(coversZones([miramar,otam], [miramar,otam]), true);
  assert.equal(coversZones([miramar], organizationZones({zones:[],network:district})), false);
  assert.equal(coversZones([district], []), false);
});
test("multiple assignments survive and duplicate keys are eliminated", () => {
  assert.deepEqual(parseZones([miramar,otam,miramar],catalog),[miramar,otam]);
  assert.deepEqual(parseZones([{...miramar,province:" buenos aires "}],catalog),[miramar]);
});
test("invalid and blank fields cannot silently become district grants", () => {
  for (const input of [[],null,[{...miramar,locality:" "}],[other],[{...miramar,locality:"Mar del Plata"}]]) {
    assert.throws(()=>parseZones(input,catalog));
  }
});
test("existing legacy zones can be preserved but not created from scratch", () => {
  assert.deepEqual(parseZones([other,miramar],catalog,[other]),[other,miramar]);
  assert.throws(()=>parseZones([other],catalog));
});
