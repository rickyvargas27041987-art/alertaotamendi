export const APP_INSTALLATION_STORAGE_KEY = "alerta_app_installation_id";
export function getOrCreateInstallationId() {
  try {
    const saved = localStorage.getItem(APP_INSTALLATION_STORAGE_KEY);
    if (saved) return saved;
    const id = typeof crypto.randomUUID === "function"
      ? crypto.randomUUID()
      : Array.from(crypto.getRandomValues(new Uint8Array(24)), n => n.toString(16).padStart(2,"0")).join("");
    localStorage.setItem(APP_INSTALLATION_STORAGE_KEY, id);
    return id;
  } catch { return ""; } // Signed cookie/network fallback remains server-side.
}
