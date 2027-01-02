import { createHmac, timingSafeEqual } from "node:crypto";

export const DAILY_LIMIT = 2;
export const MONTHLY_LIMIT = 5;
export const URGENT_CATEGORIES = ["Delito / Robo", "Accidente", "Incendio", "Emergencia"];
export const QUOTA_COOKIE = "otam_report_identity";
const hmac = (secret, value) => createHmac("sha256", secret).update(value).digest("hex");
const validInstallation = (id) => typeof id === "string" && /^[a-zA-Z0-9_-]{16,128}$/.test(id);

// The signed cookie takes precedence over any client-supplied installation ID.
// Older app versions without an ID are conservatively limited by network address.
export function quotaIdentity(request, installationId, secret) {
  if (!secret) throw new Error("Report quota signing secret is not configured");
  const cookie = request.headers.get("cookie")?.split(";").map(v => v.trim()).find(v => v.startsWith(QUOTA_COOKIE + "="))?.slice(QUOTA_COOKIE.length + 1);
  if (cookie && /^[a-f0-9]{64}\.[a-f0-9]{64}$/.test(cookie)) {
    const [id, signature] = cookie.split(".");
    if (timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(hmac(secret, "cookie:" + id), "hex"))) return { id, token: cookie };
  }
  const address = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
  const id = hmac(secret, validInstallation(installationId) ? "installation:" + installationId : "legacy:" + address);
  return { id, token: id + "." + hmac(secret, "cookie:" + id) };
}

export function quotaWindows(now) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires", year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now).map(p => [p.type, p.value]));
  const month = parts.year + "-" + parts.month;
  // Retain counters beyond the end of their calendar period; the period key,
  // not the expiry, defines the reset. This avoids timezone/DST boundary races.
  const expiresAt = new Date(now.getTime() + 62 * 86400000);
  return { day: month + "-" + parts.day, month, expiresAt };
}

export function quotaKeys(identity, now) {
  const { day, month, expiresAt } = quotaWindows(now);
  return { dayKey: "citizen-day-v1:" + identity + ":" + day, monthKey: "citizen-month-v1:" + identity + ":" + month, expiresAt };
}

export function quotaDecision(day, month, category) {
  const dailyRemaining = Math.max(0, DAILY_LIMIT - day);
  const monthlyRemaining = Math.max(0, MONTHLY_LIMIT - month);
  const exhausted = !dailyRemaining || !monthlyRemaining;
  const reviewOnly = exhausted && URGENT_CATEGORIES.includes(category);
  const message = !monthlyRemaining
    ? "Alcanzaste el máximo de 5 reportes de este mes. Podés volver a enviar reportes normales el próximo mes."
    : "Alcanzaste el máximo de 2 reportes de hoy. Podés volver a enviar reportes normales mañana.";
  return { allowed: !exhausted || reviewOnly, reviewOnly, dailyRemaining, monthlyRemaining,
    message: exhausted ? (reviewOnly ? "Tu reporte urgente será enviado solo al centro para revisión, sin avisos automáticos. Ante peligro inmediato usá los servicios oficiales." : message + " Ante una urgencia real, elegí la categoría correspondiente y contactá a los servicios oficiales.") : "" };
}
