// Shared operational rules. AI may increase, never reduce, the category's priority.
/** @typedef {"critical"|"high"|"medium"|"low"} Priority */
/** @typedef {{id:number,category:string,status:string,aiPriority?:string|null,acknowledgedAt?:string|Date|null,createdAt:string|Date}} MonitorReport */
/** @type {Record<Priority, number>} */
const rank = { low: 0, medium: 1, high: 2, critical: 3 };

/** @param {{category:string,aiPriority?:string|null}} report @returns {Priority} */
export function reportPriority(report) {
  /** @type {Priority} */
  const floor = ["Emergencia", "Delito / Robo"].includes(report.category) ? "critical" :
    ["Accidente", "Incendio"].includes(report.category) ? "high" : "low";
  const ai = /** @type {Priority} */ (report.aiPriority);
  return Object.hasOwn(rank, ai) && rank[ai] > rank[floor] ? ai : floor;
}

/** @param {{status:string,acknowledgedAt?:string|Date|null}} report */
export function needsReview(report) {
  return !report.acknowledgedAt && ["pendiente", "en_analisis"].includes(report.status);
}

/** @param {MonitorReport[]} incoming @param {Map<number,number>} previous @param {number[]} queued */
export function reconcileAlerts(incoming, previous, queued) {
  const eligible = incoming.filter(r => needsReview(r) && rank[reportPriority(r)] > 0);
  const next = new Map(eligible.map(r => [r.id, rank[reportPriority(r)]]));
  const retained = new Set(queued.filter(id => next.has(id)));
  for (const [id, priority] of next) {
    if (priority > (previous.get(id) ?? 0)) retained.add(id);
  }
  const queue = eligible.filter(r => retained.has(r.id))
    .sort((a,b) => rank[reportPriority(b)] - rank[reportPriority(a)] ||
      new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime() || a.id - b.id)
    .map(r => r.id);
  return { next, queue };
}

/** @param {number|null} lastSuccess @param {boolean} failed @param {number} now */
export function connectionStatus(lastSuccess, failed, now) {
  if (failed || (lastSuccess !== null && now - lastSuccess > 15000)) return "offline";
  return lastSuccess === null ? "connecting" : "online";
}
