export const COMMUNITY_MINUTES = 30;
export const COMMUNITY_RADIUS_KM = 5;
export const PUBLIC_REPORT_CATEGORIES = ["Delito / Robo", "Accidente", "Incendio", "Emergencia", "Defensa Civil"];
export const ACTIVE_STATUSES = ["pendiente", "en_analisis", "verificada"];
export const PREVENTIVE_STATUSES = ["pendiente", "en_revision"];

export function approximatePosition(latitude, longitude) {
  if (typeof latitude !== "number" || typeof longitude !== "number" ||
      !Number.isFinite(latitude) || !Number.isFinite(longitude) ||
      Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null;
  return { latitude: Math.round(latitude * 1000) / 1000, longitude: Math.round(longitude * 1000) / 1000 };
}
export function distanceKm(a, b) {
  const rad = Math.PI / 180;
  const h = Math.sin((b.latitude - a.latitude) * rad / 2) ** 2 +
    Math.cos(a.latitude * rad) * Math.cos(b.latitude * rad) * Math.sin((b.longitude - a.longitude) * rad / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, h)));
}
export function isRecent(date, now = Date.now()) {
  const age = now - new Date(date).getTime();
  return Number.isFinite(age) && age >= 0 && age < COMMUNITY_MINUTES * 60_000;
}
export function latitudeBounds(position) {
  // Conservative latitude band; exact circular distance is tested below.
  const margin = COMMUNITY_RADIUS_KM / 110 + 0.002;
  return { gte: Math.max(-90, position.latitude - margin), lte: Math.min(90, position.latitude + margin) };
}
export function longitudeBounds(position) {
  const maxLatitude = Math.min(90, Math.abs(position.latitude) + COMMUNITY_RADIUS_KM / 110 + 0.002);
  const margin = COMMUNITY_RADIUS_KM / (110 * Math.cos(maxLatitude * Math.PI / 180)) + 0.002;
  if (margin >= 180 || position.longitude - margin < -180 || position.longitude + margin > 180) return undefined;
  return { gte: position.longitude - margin, lte: position.longitude + margin };
}
export function publicMarker(report, origin, now = Date.now(), preventive = false) {
  if (preventive ? !PREVENTIVE_STATUSES.includes(report.status) || report.reportCount < 3
    : !PUBLIC_REPORT_CATEGORIES.includes(report.category) || !ACTIVE_STATUSES.includes(report.status)) return null;
  const date = preventive ? report.lastReportAt : report.createdAt;
  const point = approximatePosition(preventive ? report.centerLatitude : report.latitude, preventive ? report.centerLongitude : report.longitude);
  if (!point || !isRecent(date, now) || distanceKm(origin, point) > COMMUNITY_RADIUS_KM) return null;
  return { key: (preventive ? "preventive-" : "report-") + report.id, category: preventive ? "Aviso preventivo" : report.category, ...point, createdAt: new Date(date).toISOString() };
}
