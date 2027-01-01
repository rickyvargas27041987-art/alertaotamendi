export const HISTORY_PAGE_SIZE = 6;
export function splitReports(reports) {
  const sorted = [...reports].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const finalized = report => ["resuelta", "resuelto", "descartada", "descartado"].includes(report.status);
  return { active: sorted.filter(r => !finalized(r)), history: sorted.filter(finalized) };
}
export function historyPage(reports, requestedPage) {
  const pages = Math.max(1, Math.ceil(reports.length / HISTORY_PAGE_SIZE));
  const page = Math.min(pages, Math.max(1, Number.isInteger(requestedPage) ? requestedPage : 1));
  return { page, pages, items: reports.slice((page - 1) * HISTORY_PAGE_SIZE, page * HISTORY_PAGE_SIZE) };
}
