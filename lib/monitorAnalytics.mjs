import { reportPriority } from "./monitorReliability.mjs";
import { validReportCoordinates } from "./reportJurisdiction.mjs";

const DAY = 86400000;
const ZONE = "America/Argentina/Buenos_Aires";
const dayFormatter = new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" });
const hourFormatter = new Intl.DateTimeFormat("es-AR", { timeZone: ZONE, hour: "2-digit", hourCycle: "h23" });
const norm = v => String(v ?? "").trim().toLocaleLowerCase("es-AR");
const asTime = v => v == null || v === "" ? NaN : new Date(v).getTime();
const keyDay = day => new Date(day + "T00:00:00Z").getTime();
const dateKey = ms => new Date(ms).toISOString().slice(0, 10);
export function argentinaDay(value) {
  if (!Number.isFinite(asTime(value))) return "";
  const parts = Object.fromEntries(dayFormatter.formatToParts(new Date(value)).map(p => [p.type, p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
export function withinArgentinaDates(value, from = "", to = "") {
  const day = argentinaDay(value);
  return Boolean(day && (!from || day >= from) && (!to || day <= to));
}
export const territorialKey = r => JSON.stringify([norm(r.province), norm(r.district), norm(r.locality)]);
export const territorialLabel = r => [r.locality, r.district, r.province].filter(v => norm(v)).join(" · ") || "Sin jurisdicción";
export function territoryOptions(reports) {
  const groups = new Map();
  for (const r of reports) groups.set(territorialKey(r), territorialLabel(r));
  return [...groups].sort((a, b) => a[1].localeCompare(b[1], "es-AR"));
}
function counts(values) {
  const map = new Map();
  for (const v of values) map.set(v, (map.get(v) || 0) + 1);
  return [...map].sort((a,b) => b[1] - a[1] || a[0].localeCompare(b[0], "es-AR"));
}
export function summarizeReports(reports) {
  const response = reports.flatMap(r => {
    const elapsed = (asTime(r.acknowledgedAt) - asTime(r.createdAt)) / 60000;
    return Number.isFinite(elapsed) && elapsed >= 0 ? [elapsed] : [];
  });
  const resolved = reports.filter(r => r.status === "resuelta").length;
  const discarded = reports.filter(r => r.status === "descartada").length;
  return {
    total: reports.length, active: reports.length - resolved - discarded, resolved, discarded,
    averageResponse: response.length ? Math.round(response.reduce((a,b) => a+b,0) / response.length) : null,
    responseSamples: response.length,
    resolutionPercent: reports.length ? Math.round(resolved / reports.length * 100) : null,
    categories: counts(reports.map(r => r.category)),
    priorities: counts(reports.map(reportPriority)),
    statuses: counts(reports.map(r => r.status)),
    localities: counts(reports.map(territorialLabel)).slice(0,6),
    peakHours: counts(reports.flatMap(r => Number.isFinite(asTime(r.createdAt)) ? [hourFormatter.format(new Date(r.createdAt)) + ":00"] : [])).slice(0,6),
  };
}
// Explicit dates are inclusive in Argentina. Longer periods use contiguous bins
// (at most 31 bars); no data from outside the selected interval is counted.
export function activitySeries(reports, from = "", to = "", now = Date.now()) {
  const end = keyDay(to || argentinaDay(now));
  const start = from ? keyDay(from) : end - 6 * DAY;
  if (!Number.isFinite(start) || !Number.isFinite(end) || start > end) return [];
  const length = Math.floor((end - start) / DAY) + 1;
  const step = Math.max(1, Math.ceil(length / 31));
  const bins = [];
  for (let cursor = start; cursor <= end; cursor += step * DAY) {
    const last = Math.min(end, cursor + (step - 1) * DAY);
    const firstKey = dateKey(cursor), lastKey = dateKey(last);
    bins.push({key:firstKey, from:firstKey, to:lastKey, label:firstKey.slice(8) + "/" + firstKey.slice(5,7) + (step > 1 && firstKey !== lastKey ? "–" + lastKey.slice(8) + "/" + lastKey.slice(5,7) : ""), count:0});
  }
  for (const r of reports) {
    const date = argentinaDay(r.createdAt);
    if (!date) continue;
    const day = keyDay(date);
    if (day >= start && day <= end) bins[Math.floor((day-start)/(step*DAY))].count++;
  }
  return bins;
}
// Shared for map and rankings. A discarded report cannot create a hot zone.
export function hotZones(reports) {
  const groups = new Map(), seen = new Set();
  for (const r of reports) {
    if (seen.has(r.id) || r.status === "descartada" || !validReportCoordinates(r)) continue;
    seen.add(r.id);
    const latitude = Math.round(r.latitude*100)/100, longitude = Math.round(r.longitude*100)/100;
    const key = latitude.toFixed(2)+":"+longitude.toFixed(2);
    const g = groups.get(key) || {key,latitude,longitude,count:0,categories:[],localities:[]};
    g.count++;
    g.categories.push(r.category);
    g.localities.push(territorialLabel(r));
    groups.set(key,g);
  }
  return [...groups.values()].filter(g=>g.count>=2).sort((a,b)=>b.count-a.count || a.key.localeCompare(b.key)).slice(0,10).map(g=>({
    key:g.key, latitude:g.latitude, longitude:g.longitude, count:g.count,
    mainCategory:counts(g.categories)[0][0], locality:counts(g.localities)[0][0],
  }));
}
export function sameAnalysisJurisdiction(a,b) {
  return Boolean(norm(a.province) && norm(a.district) && norm(a.province) === norm(b.province) &&
    norm(a.district) === norm(b.district) && norm(a.locality) === norm(b.locality));
}
export function livePreventivePattern(alert, now = Date.now()) {
  const age = now-asTime(alert.lastReportAt);
  return ["pendiente","en_revision"].includes(alert.status) && alert.reportCount>=3 &&
    Number.isFinite(age) && age>=0 && age<30*60000 &&
    validReportCoordinates({latitude:alert.centerLatitude,longitude:alert.centerLongitude}) &&
    Number.isFinite(alert.radiusKm) && alert.radiusKm>0 && alert.radiusKm<=1.5;
}
export function patternAuthorized(alert, reports, allowed) {
  const ids = [...new Set(alert.reportIds)];
  const byId = new Map(reports.map(r=>[r.id,r]));
  return ids.length>=3 && ids.every(id => byId.has(id) && allowed(byId.get(id)));
}
