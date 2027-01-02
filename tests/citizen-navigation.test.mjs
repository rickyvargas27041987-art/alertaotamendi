import { test } from "node:test";
import assert from "node:assert/strict";
import { HOME_SCREEN, screenEntry, modalEntry, readCitizenScreen, leavingBusyReport } from "../lib/citizenNavigation.mjs";

test("report path is home, categories, form, emergency overlay", () => {
  const categories = screenEntry("alertas");
  const form = screenEntry("formulario", "Delito / Robo");
  const emergency = modalEntry(form, "emergency");
  assert.deepEqual([HOME_SCREEN.depth, categories.depth, form.depth, emergency.depth], [0,1,2,3]);
  assert.equal(emergency.category, form.category);
});

test("services and overlays take one history step each", () => {
  const services = screenEntry("servicios");
  const pharmacy = modalEntry(services, "pharmacies");
  assert.equal(pharmacy.depth, 2);
  assert.equal(modalEntry(pharmacy, "health").depth, 2);
  assert.equal(modalEntry(HOME_SCREEN, "search", "example").depth, 1);
});

test("invalid history entries fall back safely", () => {
  assert.equal(readCitizenScreen(null), null);
  assert.equal(readCitizenScreen({ otamCitizen: { ...HOME_SCREEN, view: "unknown" } }), null);
  assert.deepEqual(readCitizenScreen({ otamCitizen: HOME_SCREEN }), HOME_SCREEN);
});

test("back cannot leave a report while sending or recording but may close emergency overlay", () => {
  const form = screenEntry("formulario", "Incendio");
  assert.equal(leavingBusyReport(form, screenEntry("alertas"), true), true);
  assert.equal(leavingBusyReport(form, screenEntry("alertas"), false), false);
  assert.equal(leavingBusyReport(modalEntry(form, "emergency"), form, true), false);
});
