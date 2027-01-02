// A verified low/medium report leaves the immediate queue after 24 hours.
// Open critical/high alerts and pending investigations never expire automatically.
export const DESK_WEEK_MS = 7 * 24 * 60 * 60 * 1000;
export function isArchivedReport(report, nowMs = Date.now()) {
  const created = new Date(report.createdAt).getTime();
  return Number.isFinite(created) && created < nowMs - DESK_WEEK_MS;
}
export function isRetentionCandidate(report, nowMs = Date.now()) {
  // An old case that only just closed gets its own seven-day review window.
  if (report.resolvedAt && !isArchivedReport({createdAt:report.resolvedAt},nowMs)) return false;
  return isArchivedReport(report,nowMs) && (report.status === "descartada" || (report.status === "resuelta" && ["medium","low"].includes(reportPriority(report))));
}
export const VERIFIED_NORMAL_WINDOW_MS = 24 * 60 * 60 * 1000;
import { reportPriority, needsReview } from "./monitorReliability.mjs";
const rank = { critical: 3, high: 2, medium: 1, low: 0 };
export function isImmediateReport(report, nowMs = Date.now()) {
  if (["resuelta", "descartada"].includes(report.status)) return false;
  if (report.status !== "verificada") return true;
  if (["critical", "high"].includes(reportPriority(report))) return true;
  const created = new Date(report.createdAt).getTime();
  return !Number.isFinite(created) || created >= nowMs - VERIFIED_NORMAL_WINDOW_MS;
}
export function isOlderVerified(report, nowMs = Date.now()) {
  return report.status === "verificada" && !isImmediateReport(report, nowMs);
}
export function compareImmediate(a, b) {
  return rank[reportPriority(b)] - rank[reportPriority(a)] ||
    Number(needsReview(b)) - Number(needsReview(a)) ||
    Number(b.status !== "verificada") - Number(a.status !== "verificada") ||
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime() || b.id - a.id;
}
