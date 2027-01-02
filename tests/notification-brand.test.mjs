import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { brandedNotificationTitle, weatherNotificationContent } from "../lib/notificationBrand.mjs";

const source = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("todas las categorías identifican a Alerta OTAM al inicio sin repetir la marca", () => {
  const examples = [
    ["🚨 Alerta OTAM · Hurto / Robo", "Alerta OTAM · 🚨 Hurto / Robo"],
    ["⚠️ Alerta Otamendi · Aviso preventivo", "Alerta OTAM · ⚠️ Aviso preventivo"],
    ["Alerta meteorológica oficial", "Alerta OTAM · Alerta meteorológica oficial"],
    ["ALERTA OTAM: Incendio", "Alerta OTAM · Incendio"],
    ["👤 Alerta OTAM · Aviso cercano", "Alerta OTAM · 👤 Aviso cercano"],
    ["🚗 Alerta OTAM · Aviso cercano", "Alerta OTAM · 🚗 Aviso cercano"],
    ["", "Alerta OTAM"],
    [null, "Alerta OTAM"],
  ];
  for (const [input, expected] of examples) {
    assert.equal(brandedNotificationTitle(input), expected);
    assert.equal(brandedNotificationTitle(expected), expected);
  }
});

test("avisos meteorológicos conservan la fuente SMN, evento y jurisdicción", () => {
  for (const severity of ["extreme", "severe", "moderate", null]) {
    const message = weatherNotificationContent({severity, event: "Tormentas", areaDescription: "General Alvarado"});
    assert.match(message.title, /^Alerta OTAM · .*meteorológic[oa] SMN$/u);
    assert.match(message.body, /^Fuente: Servicio Meteorológico Nacional \(SMN\)\. Tormentas · General Alvarado$/);
  }
  assert.match(weatherNotificationContent({severity: "severe", event: "Viento", headline: "Viento intenso"}).body, /Viento intenso$/);
});

test("FCM y Web Push usan el título unificado; Firebase conserva ambos formatos de entrega", () => {
  const fcm = source("lib/fcm.ts");
  const web = source("lib/webPush.ts");
  assert.match(fcm, /const title = brandedNotificationTitle\(payload.title\)/);
  assert.match(fcm, /notification: \{\s*title,\s*body: payload.body/);
  assert.match(fcm, /data: \{\s*title,\s*body: payload.body/);
  assert.match(fcm, /payload.showWhenBackground/);
  assert.match(web, /title: brandedNotificationTitle\(payload.title\)/);
  assert.match(web, /icon: brandIcon\("siren", 192\)/);
  assert.ok(web.includes('badge: "/icons/otam-siren-badge-v1-96.png"'));
  assert.match(source("lib/weatherAlerts.ts"), /const \{ title, body \} = weatherNotificationContent\(alert\)/);
});

test("notificación web identifica el remitente incluso con un payload meteorológico anterior", async () => {
  const listeners = new Map();
  let shown;
  let foreground;
  const self = {
    addEventListener: (event, callback) => listeners.set(event, callback),
    clients: { matchAll: async () => [{postMessage: message => foreground = message}] },
    registration: {showNotification: async (title, options) => shown = {title, ...options}},
  };
  runInNewContext(source("public/sw.js"), {self});
  const push = listeners.get("push");
  let pending;
  push({
    data: {json: () => ({title: "🌦️ Aviso meteorológico oficial", body: "Tormentas", tag: "weather-45", priority: "high", url: "/", badge: "/icons/otam-siren-v1-maskable-192.png"})},
    waitUntil: promise => pending = promise,
  });
  await pending;
  assert.equal(shown.title, "Alerta OTAM · 🌦️ Aviso meteorológico oficial");
  assert.equal(shown.icon, "/icons/otam-siren-v1-192.png");
  assert.equal(shown.badge, "/icons/otam-siren-badge-v1-96.png");
  assert.equal(shown.tag, "weather-45");
  assert.equal(shown.data.url, "/");
  assert.equal(shown.data.priority, "high");
  assert.equal(foreground.payload.title, shown.title);
});

test("el icono de notificación es un PNG de 96x96 con canal alfa", () => {
  const badge = readFileSync(new URL("../public/icons/otam-siren-badge-v1-96.png", import.meta.url));
  assert.equal(badge.toString("hex", 0, 8), "89504e470d0a1a0a");
  assert.equal(badge.readUInt32BE(16), 96);
  assert.equal(badge.readUInt32BE(20), 96);
  assert.equal(badge[25], 6); // PNG RGBA
});
