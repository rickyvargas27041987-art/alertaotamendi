export const HOME_SCREEN = Object.freeze({ view: "inicio", category: "", modal: null, depth: 0 });
const VIEWS = ["inicio", "alertas", "formulario", "servicios"];
const MODALS = ["info", "health", "police", "pharmacies", "emergency", "search"];
export function readCitizenScreen(state) {
  const s = state?.otamCitizen;
  if (!s || !VIEWS.includes(s.view) || typeof s.category !== "string" ||
      !Number.isInteger(s.depth) || s.depth < 0 || s.depth > 3 ||
      (s.modal !== null && !MODALS.includes(s.modal))) return null;
  if (s.depth !== screenEntry(s.view, s.category).depth + (s.modal ? 1 : 0)) return null;
  if (s.modal === "search" && typeof s.detailId !== "string") return null;
  return s;
}
export function screenEntry(view, category = "") {
  return { view, category, modal: null, depth: view === "inicio" ? 0 : view === "formulario" ? 2 : 1 };
}
export function modalEntry(current, modal, detailId = "") {
  return { ...current, modal, detailId, depth: current.depth + (current.modal ? 0 : 1) };
}
export function leavingBusyReport(current, next, busy) {
  return busy && current.view === "formulario" &&
    (next.view !== "formulario" || next.category !== current.category);
}
