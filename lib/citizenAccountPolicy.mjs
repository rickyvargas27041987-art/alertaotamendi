export const ACCESS_MODES = ["OFF", "OPTIONAL", "REQUIRED"];

export function normalizeEmail(raw) {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length <= 254 && /^[^\s@]+@[^\s@.]+(?:\.[^\s@.]+)+$/.test(email) ? email : null;
}
export function validOtp(raw) {
  return typeof raw === "string" && /^[0-9]{6}$/.test(raw);
}
export function citizenWriteDecision(mode, signedIn, suspended = false) {
  if (suspended) return { allowed: false, status: 403, code: "ACCOUNT_SUSPENDED", message: "Tu cuenta está suspendida. Contactá al administrador." };
  if (mode === "REQUIRED" && !signedIn) return { allowed: false, status: 401, code: "ACCOUNT_REQUIRED", message: "Necesitás verificar tu correo para usar esta función. Ante peligro inmediato, contactá a los servicios oficiales." };
  return { allowed: true, status: 200, code: "OK", message: "" };
}
export function citizenQuotaKey(id, installationKey) {
  return id ? "account:" + id : installationKey;
}
