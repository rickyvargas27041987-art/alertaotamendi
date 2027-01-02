// Resolve only unambiguous catalog names. Never infer a jurisdiction from the
// nearest locality or guess which side of an administrative border a point is on.
const norm = value => typeof value === "string" ? value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLocaleLowerCase("es-AR") : "";
export const missingJurisdiction = report => !norm(report.province) || !norm(report.district);
export function validReportCoordinates(report) {
  return typeof report.latitude === "number" && typeof report.longitude === "number" &&
    Number.isFinite(report.latitude) && Number.isFinite(report.longitude) &&
    Math.abs(report.latitude) <= 90 && Math.abs(report.longitude) <= 180;
}
export function canonicalJurisdiction(input, catalog) {
  if (missingJurisdiction(input)) return null;
  const candidates = catalog.filter(item => norm(item.provincia) === norm(input.province) &&
    norm(item.municipio || item.departamento) === norm(input.district));
  const districts = new Map(candidates.map(item => [JSON.stringify([item.provincia,item.municipio || item.departamento]),item]));
  if (districts.size !== 1) return null;
  const first = candidates[0];
  const localities = [...new Set(candidates.filter(item => norm(input.locality) && norm(item.nombre) === norm(input.locality)).map(item => item.nombre))];
  return { province:first.provincia, district:first.municipio || first.departamento, locality:localities.length === 1 ? localities[0] : null };
}
export function sameKnownJurisdiction(existing, proposed) {
  return ["province","district","locality"].every(key => !norm(existing[key]) || norm(existing[key]) === norm(proposed[key]));
}
