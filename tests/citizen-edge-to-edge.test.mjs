import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import ts from "typescript";
const source = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const js = ts.transpileModule(source("app/components/InstalledAppViewport.tsx"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
function mount({ pathname = "/", android = true, standalone = true, native = false, ios = false } = {}) {
  const original = "width=device-width, initial-scale=1, maximum-scale=2, viewport-fit=auto";
  const viewport = { content: original };
  const classes = new Set();
  let cleanup;
  const context = {
    exports: {},
    require: name => name === "react" ? { useEffect: fn => { cleanup = fn(); } } : { usePathname: () => pathname },
    document: {
      querySelector: () => viewport,
      documentElement: { classList: { add: (...n) => n.forEach(x => classes.add(x)), remove: (...n) => n.forEach(x => classes.delete(x)) } },
    },
    navigator: { userAgent: android ? "Mozilla Android Chrome" : "Mozilla", standalone: ios },
    window: { matchMedia: () => ({ matches: standalone }), AlertaAndroid: native ? { isNativeAndroid: () => true } : undefined,
      setTimeout: () => 1, setInterval: () => 2, clearTimeout() {}, clearInterval() {} },
  };
  runInNewContext(js, context);
  context.exports.default();
  return { viewport, classes, original, cleanup };
}
test("solo la app ciudadana web de Android solicita viewport-fit=cover", () => {
  for (const pathname of ["/", "/cuenta", "/mapa", "/mis-reportes", "/instalar/123", "/privacidad"]) {
    const app = mount({ pathname });
    assert.ok(app.classes.has("otam-edge-to-edge"), pathname);
    assert.match(app.viewport.content, /viewport-fit=cover/);
    assert.equal(app.viewport.content.match(/viewport-fit=/g).length, 1);
    assert.match(app.viewport.content, /maximum-scale=1, user-scalable=no/);
    app.cleanup();
    assert.equal(app.viewport.content, app.original);
    assert.equal(app.classes.size, 0);
  }
});
test("navegador, Android nativo, iOS, operador y monitoreo no activan edge-to-edge", () => {
  for (const config of [{ standalone: false }, { native: true }, { android: false, standalone: false, ios: true }, { android: false }, { pathname: "/operativo" }, { pathname: "/admin" }]) {
    const app = mount(config);
    assert.equal(app.classes.has("otam-edge-to-edge"), false);
    assert.doesNotMatch(app.viewport.content, /viewport-fit=cover/);
    app.cleanup?.();
    assert.equal(app.viewport.content, app.original);
  }
});
test("controles, avisos y llamadas de emergencia respetan los insets del sistema", () => {
  const css = source("app/globals.css");
  const page = source("app/page.tsx");
  assert.match(css, /--otam-safe-bottom: env\(safe-area-inset-bottom, 0px\)/);
  assert.match(css, /\.citizen-report-actions \{ padding-bottom: max\(8px, var\(--otam-safe-bottom\)\)/);
  assert.match(css, /\.citizen-safe-emergency \{\s*bottom: calc\(\.75rem \+ var\(--otam-safe-bottom\)\)/);
  assert.match(css, /\.citizen-safe-overlay \{\s*inset: var\(--otam-safe-top\) var\(--otam-safe-right\) var\(--otam-safe-bottom\)/);
  for (const cls of ["citizen-safe-header", "citizen-safe-banner", "citizen-safe-overlay", "citizen-safe-emergency"]) assert.ok(page.includes(cls));
});
