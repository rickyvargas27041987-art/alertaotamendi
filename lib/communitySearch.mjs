export const SEARCH_CATEGORIES = ["Mascota perdida", "Mascota encontrada", "Vehículo buscado", "Bicicleta buscada"];
export const SEARCH_DAYS = 14;
export const ACTIVE_SEARCH_REPORTS = ["pendiente", "en_analisis", "verificada"];
export function publicSearchText(value, min, max) {
  if (typeof value !== "string") return null;
  const clean = value.trim().replace(/\s+/g, " ");
  // No teléfonos, correos, enlaces ni menciones en el anuncio público.
  if (clean.length < min || clean.length > max || /(?:\d[\s().+-]*){7,}|@|https?:|www\./i.test(clean)) return null;
  return clean;
}
export function searchPhoto(value) {
  if (typeof value !== "string" || value.length > 800000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) return null;
  const bytes = Buffer.from(value, "base64");
  if (bytes.length < 4 || bytes.length > 600000 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) return null;
  return bytes;
}
export function publicSearchCard(row) {
  return { id: row.id, category: row.category, title: row.title, description: row.description, locality: row.locality, district: row.district, publishedAt: row.publishedAt, expiresAt: row.expiresAt };
}
export const SEARCH_RADIUS_KM = 5;
export function normalizeSearchPlace(value) {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
}
export function searchTownCenter(source, towns) {
  const norm = normalizeSearchPlace;
  const matches = towns.filter(t => norm(t.provincia) === norm(source.province) && [t.municipio,t.departamento].some(v => norm(v) === norm(source.district)) && norm(t.nombre) === norm(source.locality) && Boolean(source.locality));
  return matches.length === 1 ? { latitude: matches[0].lat, longitude: matches[0].lon } : null;
}
