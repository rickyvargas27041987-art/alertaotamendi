// Territorial containment is directional: a locality never grants the district.
export const zoneName = (value) => typeof value === "string" ? value.trim().toLocaleLowerCase("es-AR") : "";
export const zoneKey = (zone) => JSON.stringify([zoneName(zone.province), zoneName(zone.district), zoneName(zone.locality)]);
export function zoneCovers(grant, target) {
  return Boolean(zoneName(grant.province) && zoneName(grant.district) &&
    zoneName(grant.province) === zoneName(target.province) &&
    zoneName(grant.district) === zoneName(target.district) &&
    (!zoneName(grant.locality) || zoneName(grant.locality) === zoneName(target.locality)));
}
export function coversZones(grants, targets) {
  return targets.length > 0 && targets.every(target => grants.some(grant => zoneCovers(grant, target)));
}
export function organizationZones(org) {
  return org.zones.length ? org.zones : [{province: org.network.province, district: org.network.district, locality: null}];
}
export function parseZones(input, catalog, existing = []) {
  if (!Array.isArray(input) || !input.length || input.length > 100) throw new Error("Asigná entre 1 y 100 jurisdicciones completas.");
  const result = new Map();
  for (const raw of input) {
    if (!raw || typeof raw.province !== "string" || typeof raw.district !== "string" ||
        (raw.locality !== null && raw.locality !== undefined && typeof raw.locality !== "string")) {
      throw new Error("Jurisdicción inválida.");
    }
    const zone = {province: raw.province.trim(), district: raw.district.trim(), locality: raw.locality == null ? null : raw.locality.trim()};
    if (!zone.province || !zone.district || zone.locality === "") throw new Error("Completá la provincia, partido y localidad cuando corresponda.");
    // Permit unchanged legacy names, but never create new unknown assignments.
    const previous = existing.find(item => zoneKey(item) === zoneKey(zone));
    const match = catalog.find(item => zoneName(item.provincia) === zoneName(zone.province) &&
      zoneName(item.municipio || item.departamento) === zoneName(zone.district) &&
      (zone.locality === null || zoneName(item.nombre) === zoneName(zone.locality)));
    if (!previous && !match) throw new Error("La jurisdicción no existe en el catálogo de localidades.");
    const normalized = previous ? {province: previous.province, district: previous.district, locality: previous.locality} :
      {province: match.provincia, district: match.municipio || match.departamento, locality: zone.locality === null ? null : match.nombre};
    result.set(zoneKey(normalized), normalized);
  }
  return [...result.values()];
}
