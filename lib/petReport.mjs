export const PET_CATEGORY = "Mascotas perdidas";
export const PET_KINDS = ["lost", "found"];
export const PET_LOOKBACK_DAYS = 30;
export function normalizeContact(value) {
  if (typeof value !== "string" || value.length > 40 || !/^\+?[\d ()-]+$/.test(value.trim())) return null;
  const digits = value.replace(/\D/g, "");
  if (digits.length < 10 || digits.length > 15 || /^([0-9])\1+$/.test(digits)) return null;
  return (value.trim().startsWith("+") ? "+" : "") + digits;
}
export function petValidation(kind, description, phone, hasPhoto) {
  if (!PET_KINDS.includes(kind)) return "Elegí si la mascota está perdida o encontrada.";
  if (typeof description !== "string" || description.trim().length < 10 || description.trim().length > 1000) return "Describí la mascota y el lugar donde se perdió o encontró (al menos 10 caracteres).";
  if (!normalizeContact(phone)) return "Ingresá un teléfono válido con código de área.";
  if (!hasPhoto) return "Adjuntá una foto de la mascota.";
  return null;
}
export function photoPath(value, base) {
  try {
    const url = new URL(value);
    const prefix = "/storage/v1/object/public/alertas/";
    if (url.protocol !== "https:" || url.origin !== new URL(base).origin || !url.pathname.startsWith(prefix) || url.search || url.hash) return null;
    const path = url.pathname.slice(prefix.length);
    return /^fotos\/\d{4}-\d{2}-\d{2}\/[a-f0-9-]{36}\.[a-z0-9]{1,8}$/i.test(path) ? path : null;
  } catch { return null; }
}
const stop = new Set("mascota perro perra gato gata animal perdido perdida encontre encontrado encontrada tiene color calle cerca zona barrio donde desde busca buscar ayer hoy una uno con por los las para muy del que esta este nuestro nuestra".split(" "));
export function petTextSimilarity(a, b) {
  const words = value => new Set(value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").split(/[^a-z]+/).filter(w => w.length >= 3 && !stop.has(w)));
  const x = words(a), y = words(b);
  const shared = [...x].filter(w => y.has(w)).length;
  return { shared, score: shared / Math.max(1, x.size, y.size) };
}
export function cleanPetDescription(value) {
  return value.replace(/(?:\+?\d[\s().-]*){7,}/g, "[dato omitido]").slice(0, 1000);
}
export function acceptedVisualMatches(items, candidateIds) {
  if (!Array.isArray(items)) return [];
  const seen = new Set();
  return items.filter(item => item && Number.isInteger(item.id) && candidateIds.includes(item.id) && typeof item.reason === "string" && Number.isFinite(item.confidence) && item.confidence >= .72 && item.confidence <= 1 && !seen.has(item.id) && seen.add(item.id))
    .map(item => ({ id: item.id, confidence: item.confidence, reason: item.reason.slice(0, 500) }));
}
