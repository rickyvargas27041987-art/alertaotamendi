import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const source = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");

test("recursos de marca en tamaños correctos y diseños separados", () => {
  for (const kind of ["siren", "monitor"]) {
    for (const size of [32, 180, 192, 512]) {
      for (const prefix of size >= 192 ? ["", "maskable-"] : [""]) {
        const file = readFileSync(new URL(`../public/icons/otam-${kind}-v1-${prefix}${size}.png`, import.meta.url));
        assert.equal(file.toString("hex", 0, 8), "89504e470d0a1a0a");
        assert.equal(file.readUInt32BE(16), size);
        assert.equal(file.readUInt32BE(20), size);
      }
    }
  }
  assert.notDeepEqual(readFileSync(new URL("../public/icons/otam-siren-v1-192.png", import.meta.url)), readFileSync(new URL("../public/icons/otam-monitor-v1-192.png", import.meta.url)));
});

test("los accesos existentes conservan identificador y rutas de lanzamiento", () => {
  const dedicated = JSON.parse(source("public/icons/otam-monitor-v1.webmanifest"));
  const direct = JSON.parse(source("public/icons/otam-monitor-v1-direct.webmanifest"));
  assert.equal(dedicated.id, "/");
  assert.equal(dedicated.start_url, "/");
  assert.equal(direct.id, "/admin");
  assert.equal(direct.start_url, "/admin");
  for (const manifest of [dedicated, direct]) {
    assert.equal(manifest.short_name, "Alerta OTAM");
    assert.ok(manifest.icons.every((icon) => icon.src.includes("otam-monitor-v1")));
  }
  assert.match(source("app/manifest.ts"), /brandManifestIcons\("siren"\)/);
  assert.match(source("lib/localInstallation.ts"), /id: base/);
  assert.match(source("lib/localInstallation.ts"), /start_url: `\$\{base\}\?abrir=1`/);
  assert.match(source("lib/localInstallation.ts"), /brandManifestIcons\("siren"\)/);
});

test("el tema de instalacion ciudadana coincide con el fondo y la pagina", () => {
  const viewport = source("app/layout.tsx").match(/themeColor:\s*"([^"]+)"/)?.[1];
  assert.equal(viewport, "#020617");
  for (const path of ["app/manifest.ts", "lib/localInstallation.ts"]) {
    const manifest = source(path);
    assert.equal(manifest.match(/theme_color:\s*"([^"]+)"/)?.[1], viewport, path);
    assert.equal(manifest.match(/background_color:\s*"([^"]+)"/)?.[1], viewport, path);
  }
});
