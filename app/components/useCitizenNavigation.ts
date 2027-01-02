"use client";
import { useEffect, useRef, useState } from "react";
import { HOME_SCREEN, readCitizenScreen, screenEntry, modalEntry, leavingBusyReport } from "@/lib/citizenNavigation.mjs";

type View = "inicio" | "alertas" | "formulario" | "servicios";
type Modal = "info" | "health" | "police" | "pharmacies" | "emergency" | "search";
type Screen = { view: View; category: string; modal: Modal | null; depth: number; detailId?: string };
export function useCitizenNavigation(isBusy: () => boolean) {
  const [screen, setScreen] = useState<Screen>(HOME_SCREEN as Screen);
  const current = useRef<Screen>(HOME_SCREEN as Screen);
  const busy = useRef(isBusy);
  busy.current = isBusy;
  const moving = useRef(false);
  const allowed = useRef(false);
  function apply(next: Screen) {
    current.current = next;
    setScreen(next);
  }
  function write(next: Screen, replace = false) {
    const state = { ...window.history.state, otamCitizen: next };
    if (replace) window.history.replaceState(state, "", window.location.href);
    else window.history.pushState(state, "", window.location.href);
    apply(next);
  }
  useEffect(() => {
    // Keep Next's own history metadata. Restore same-document entries on remount.
    const previous = readCitizenScreen(window.history.state) as Screen | null;
    write(previous ?? HOME_SCREEN as Screen, true);
    function onPop(event: PopStateEvent) {
      const next = (readCitizenScreen(event.state) ?? HOME_SCREEN) as Screen;
      const permit = allowed.current;
      allowed.current = false;
      moving.current = false;
      if (!permit && leavingBusyReport(current.current, next, busy.current())) {
        write(current.current); // preserve the report while uploading or recording
        return;
      }
      if (current.current.view !== next.view) window.scrollTo({ top: 0, behavior: "instant" });
      apply(next);
    }
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  function goBack(steps = 1, permit = false) {
    if (moving.current || current.current.depth < steps) return;
    moving.current = true;
    allowed.current = permit;
    window.history.go(-steps);
  }
  function openView(view: View, category = "") {
    if (moving.current || busy.current() || current.current.view === view) return;
    write(screenEntry(view, category) as Screen);
  }
  function openModal(modal: Modal, detailId = "") {
    if (moving.current || (current.current.modal === modal && (modal !== "search" || current.current.detailId === detailId))) return;
    write(modalEntry(current.current, modal, detailId) as Screen, current.current.modal !== null);
  }
  function closeModal(modal: Modal) {
    if (current.current.modal === modal) goBack();
  }
  function finishReport() {
    const steps = current.current.depth - 1;
    if (current.current.view === "formulario" && steps > 0) goBack(steps, true);
  }
  return { screen, openView, openModal, closeModal, back: () => goBack(), finishReport };
}
