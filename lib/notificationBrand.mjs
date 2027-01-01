// A visible sender on both FCM and Web Push, regardless of the installed app label.
const sender = "Alerta OTAM";

/** @param {unknown} value */
export function brandedNotificationTitle(value) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) return sender;
  // Accept the existing emoji-first format and the historic app name.
  const legacy = text.match(/^([^\p{L}\p{N}]*?)alerta\s+otam(?:endi)?(?=$|[\s·:–—-])/iu);
  if (!legacy) return `${sender} · ${text}`;
  const detail = text.slice(legacy[0].length).replace(/^[\s·:–—-]+/, "").trim();
  if (!detail) return sender;
  const emoji = legacy[1].trim();
  return `${sender} · ${emoji ? emoji + " " : ""}${detail}`;
}

/** @param {{severity?: string|null, headline?: string|null, event: string, areaDescription?: string|null}} alert */
export function weatherNotificationContent(alert) {
  const severity = alert.severity?.toLowerCase();
  const label = severity === "extreme"
    ? "🚨 Alerta meteorológica SMN"
    : severity === "severe"
      ? "⚠️ Alerta meteorológica SMN"
      : "🌦️ Aviso meteorológico SMN";
  const area = alert.areaDescription?.trim();
  const summary = alert.headline?.trim() || (area ? `${alert.event} · ${area}` : alert.event);
  return {
    title: brandedNotificationTitle(label),
    body: `Fuente: Servicio Meteorológico Nacional (SMN). ${summary.slice(0, 220)}`,
  };
}
