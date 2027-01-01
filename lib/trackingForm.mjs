export const TRACKING_PHOTO_MAX = 10 * 1024 * 1024;
export const TRACKING_PHOTO_ACCEPT = "image/jpeg,image/png,image/webp,image/heic,image/heif";

/** @param {File[]} files */
export function validateTrackingPhoto(files) {
  if (files.length !== 1) return { file: null, error: "Seleccioná una sola foto de referencia." };
  const file = files[0];
  if (!TRACKING_PHOTO_ACCEPT.split(",").includes(file.type.toLowerCase())) {
    return { file: null, error: "Formato no admitido. Usá JPG, PNG, WEBP, HEIC o HEIF." };
  }
  if (file.size <= 0 || file.size > TRACKING_PHOTO_MAX) {
    return { file: null, error: "La foto debe tener contenido y pesar como máximo 10 MB." };
  }
  return { file, error: "" };
}

/** @param {string|null|undefined} value */
export function trackingSearchText(value) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("es-AR").trim();
}

/** @param {string|null|undefined} value */
export function trackingPlate(value) {
  return trackingSearchText(value).replace(/[^a-z0-9]/g, "");
}

/** @param {string} query @param {(string|null|undefined)[]} values @param {string|null|undefined} plate */
export function matchesTrackingSearch(query, values, plate) {
  const term = trackingSearchText(query);
  if (!term) return true;
  const tokens = term.split(/\s+/);
  const haystack = values.map(trackingSearchText).join(" ");
  const plateTerm = trackingPlate(term);
  return tokens.every(token => haystack.includes(token)) || Boolean(plateTerm && plate && trackingPlate(plate).includes(plateTerm));
}

/** Validate new reference URLs against the existing signed-upload destination.
 * @param {string} value @param {string|undefined} supabaseUrl
 */
export function isTrackingPhotoUrl(value, supabaseUrl) {
  if (!supabaseUrl) return false;
  try {
    const url = new URL(value);
    const storage = new URL(supabaseUrl);
    return url.protocol === "https:" && url.origin === storage.origin &&
      !url.username && !url.password && !url.search && !url.hash &&
      /^\/storage\/v1\/object\/public\/alertas\/fotos\/\d{4}-\d{2}-\d{2}\/[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}\.[a-z0-9]{1,8}$/i.test(url.pathname);
  } catch { return false; }
}
