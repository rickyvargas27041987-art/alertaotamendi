/** A geographic label is never used to choose candidates. It only routes results. */
export function normalizedZone(value) {
  return (value || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLocaleLowerCase("es-AR");
}
export function zoneIncludes(zone, place) {
  return !!zone.province && !!zone.district && !!place.province && !!place.district &&
    normalizedZone(zone.province) === normalizedZone(place.province) &&
    normalizedZone(zone.district) === normalizedZone(place.district) &&
    (!zone.locality || normalizedZone(zone.locality) === normalizedZone(place.locality));
}
export function isCrossJurisdiction(target, report) {
  return !!target.province && !!target.district && !!report.province && !!report.district &&
    (normalizedZone(target.province) !== normalizedZone(report.province) || normalizedZone(target.district) !== normalizedZone(report.district) || (!!target.locality && !!report.locality && normalizedZone(target.locality) !== normalizedZone(report.locality)));
}
export function exactPlateInText(text, plate) {
  const compact = String(plate || "").toUpperCase().replace(/[^A-Z0-9]/g,"");
  if (!/^(?:[A-Z]{3}[0-9]{3}|[A-Z]{2}[0-9]{3}[A-Z]{2}|[A-Z][0-9]{3}[A-Z]{3}|[A-Z]{3}[0-9]{3}[A-Z])$/.test(compact)) return false;
  // Permit usual spaces/hyphens between characters, never a substring of another token.
  const expression = compact.split("").join("[ -]*");
  return new RegExp("(?:^|[^A-Z0-9])"+expression+"(?=$|[^A-Z0-9])","i").test(String(text));
}
export function validVisualResults(matches, ids, type = "VEHICLE") {
  if (!Array.isArray(matches)) return [];
  const allowed = new Set(ids);
  const seen = new Set();
  return matches.filter(m=>m && Number.isInteger(m.targetId) && allowed.has(m.targetId) && !seen.has(m.targetId) && typeof m.reason==="string" && (type!=="PERSON" || (!/rostro|reconocimiento facial|biometr|identidad confirmada|misma persona|facciones|cara igual/i.test(m.reason) && /ropa|prenda|campera|camisa|pantal[oó]n|calzado|zapatilla|mochila|gorra|sombrero|accesorio|vestimenta|remera|abrigo/i.test(m.reason))) && Number.isFinite(m.confidence) && m.confidence>=.82 && m.confidence<=1 && seen.add(m.targetId))
    .map(m=>({ targetId:m.targetId, confidence:m.confidence, reason:m.reason.slice(0,600) }));
}
