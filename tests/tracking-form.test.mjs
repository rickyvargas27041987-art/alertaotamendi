import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { TRACKING_PHOTO_MAX, validateTrackingPhoto, matchesTrackingSearch, isTrackingPhotoUrl } from "../lib/trackingForm.mjs";

const file = (type, size = 500, name = "foto") => ({ type, size, name });
test("acepta captura PNG, JPEG, WebP y HEIC sin alterar el archivo original", () => {
  for (const type of ["image/png","image/jpeg","image/webp","image/heic","image/heif"]) {
    const f = file(type); assert.equal(validateTrackingPhoto([f]).file, f);
  }
});
test("rechaza múltiples archivos, PDF, SVG, archivos vacíos y mayores a 10 MB", () => {
  for (const list of [[], [file("image/png"), file("image/jpeg")], [file("application/pdf")], [file("image/svg+xml")], [file("image/jpeg", 0)], [file("image/png", TRACKING_PHOTO_MAX + 1)]]) {
    const result = validateTrackingPhoto(list); assert.equal(result.file, null); assert.ok(result.error);
  }
  assert.equal(validateTrackingPhoto([file("image/jpeg", TRACKING_PHOTO_MAX)]).error, "");
});
test("búsqueda sin acentos y patente con separadores", () => {
  const fields = ["Juan Pérez", "Comandante Nicanor Otamendi", "Ford gris", "42"];
  assert.equal(matchesTrackingSearch("perez otamendi", fields, "AB 123 CD"), true);
  assert.equal(matchesTrackingSearch("ab-123 cd", fields, "AB123CD"), true);
  assert.equal(matchesTrackingSearch("42", fields, "AB123CD"), true);
  assert.equal(matchesTrackingSearch("azul", fields, "AB123CD"), false);
});
test("referencias solo admiten URL de fotos de la propia instalación", () => {
  const base = "https://test.supabase.co";
  const path = "/storage/v1/object/public/alertas/fotos/2027-01-01/12345678-abcd-1234-efab-123456789012.png";
  assert.equal(isTrackingPhotoUrl(base + path, base), true);
  for (const value of ["https://example.com"+path, base+path+"?external=1", "http://test.supabase.co"+path, base+"/other.png", base+path.replace("fotos","videos")]) assert.equal(isTrackingPhotoUrl(value, base), false);
  assert.equal(isTrackingPhotoUrl(base + path, undefined), false);
});
test("portapapeles, arrastre y selector convergen en la misma validación", () => {
  const page = readFileSync(new URL("../app/admin/seguimientos/page.tsx", import.meta.url),"utf8");
  const input = readFileSync(new URL("../app/components/TrackingPhotoInput.tsx", import.meta.url),"utf8");
  assert.match(page,/window.addEventListener\("paste", handlePaste\)/);
  assert.match(page,/validateTrackingPhoto\(files\)/);
  assert.match(input,/onDrop=/);
  assert.match(input,/onFiles\(Array.from\(event.dataTransfer.files\)\)/);
  assert.match(input,/if \(files.length\) onFiles\(files\)/);
  assert.match(input,/URL.revokeObjectURL/);
  assert.match(page,/savedDrafts.current\[tab\] = \{ form, photo, photoError \}/);
});
