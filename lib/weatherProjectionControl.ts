// Estado exclusivamente visual: nunca modifica las alertas oficiales del SMN.
export const WEATHER_PROJECTION_KEY = "alerta_otamendi_weather_projection_v1";
const WEATHER_PROJECTION_CHANGED = "alerta:weather-projection-changed";

export type WeatherProjectionAlert = {
  id: number;
  event: string;
  severity: string | null;
  headline: string | null;
  description: string | null;
  instruction: string | null;
  areaDescription: string | null;
  onsetAt: string | null;
  expiresAt: string | null;
};

export function parseWeatherProjection(
  raw: string | null,
  now = Date.now()
): WeatherProjectionAlert | null {
  if (!raw) return null;
  try {
    const command = JSON.parse(raw);
    if (command?.action !== "SHOW") return null;
    const alert = command.alert;
    if (!alert || !Number.isFinite(alert.id) || typeof alert.event !== "string") {
      return null;
    }
    const text = (value: unknown): string | null =>
      typeof value === "string" ? value : null;
    const expiresAt = text(alert.expiresAt);
    const expiresMs = expiresAt ? Date.parse(expiresAt) : NaN;
    if (Number.isFinite(expiresMs) && expiresMs <= now) return null;

    return {
      id: alert.id,
      event: alert.event,
      severity: text(alert.severity),
      headline: text(alert.headline),
      description: text(alert.description),
      instruction: text(alert.instruction),
      areaDescription: text(alert.areaDescription),
      onsetAt: text(alert.onsetAt),
      expiresAt,
    };
  } catch {
    return null;
  }
}

export function readWeatherProjection() {
  try {
    return parseWeatherProjection(window.localStorage.getItem(WEATHER_PROJECTION_KEY));
  } catch {
    return null;
  }
}

export function writeWeatherProjection(alert: WeatherProjectionAlert | null) {
  // Preserva el protocolo SHOW/HIDE de las pantallas anteriores.
  const command = alert
    ? { action: "SHOW", timestamp: Date.now(), alert }
    : { action: "HIDE", timestamp: Date.now() };
  window.localStorage.setItem(WEATHER_PROJECTION_KEY, JSON.stringify(command));
  window.dispatchEvent(new Event(WEATHER_PROJECTION_CHANGED));
}

export function watchWeatherProjection(
  onChange: (alert: WeatherProjectionAlert | null) => void
) {
  let last = "";
  let initialized = false;
  const sync = () => {
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(WEATHER_PROJECTION_KEY);
    } catch {
      // Same behavior as an empty projection if local storage is unavailable.
    }
    const alert = parseWeatherProjection(raw);
    const snapshot = JSON.stringify([raw, alert]);
    if (initialized && snapshot === last) return;
    initialized = true;
    last = snapshot;
    onChange(alert);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === WEATHER_PROJECTION_KEY || event.key === null) sync();
  };
  sync();
  window.addEventListener("storage", onStorage);
  window.addEventListener("focus", sync);
  window.addEventListener(WEATHER_PROJECTION_CHANGED, sync);
  // También cubre reinicios, cambios en la misma ventana y vencimientos.
  const interval = window.setInterval(sync, 1000);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener("focus", sync);
    window.removeEventListener(WEATHER_PROJECTION_CHANGED, sync);
    window.clearInterval(interval);
  };
}
