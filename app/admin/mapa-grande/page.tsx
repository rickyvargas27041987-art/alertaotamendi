"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { connectionStatus, reportPriority as priorityOf } from "@/lib/monitorReliability.mjs";
import { useRouter } from "next/navigation";
import {
  watchWeatherProjection,
  type WeatherProjectionAlert,
} from "@/lib/weatherProjectionControl";

const MapaAlertas = dynamic(() => import("../../components/MapaAlertas"), { ssr: false });

type Priority = "critical" | "high" | "medium" | "low";
type Report = {
  id: number; category: string; description?: string; status: string;
  latitude: number | null; longitude: number | null; createdAt: string;
  aiPriority?: string | null; aiSummary?: string | null;
};
type Zone = { province: string; district: string; locality: string | null };
type FocusTarget = { latitude: number; longitude: number; radiusMeters?: number; key: number };
type AlertCard = { report: Report; priority: Priority; address: string; area: string; manual?: boolean };
function weatherSeverityInfo(value: string | null) {
  const severity = value?.toLowerCase() || "";

  if (severity === "extreme") {
    return {
      label: "EXTREMA",
      icon: "🚨",
      border: "border-red-400/70",
      badge: "border-red-400 bg-red-500/25 text-red-200",
    };
  }

  if (severity === "severe") {
    return {
      label: "SEVERA",
      icon: "⚠️",
      border: "border-orange-400/70",
      badge: "border-orange-400 bg-orange-500/25 text-orange-200",
    };
  }

  if (severity === "moderate") {
    return {
      label: "MODERADA",
      icon: "🟡",
      border: "border-yellow-400/70",
      badge: "border-yellow-400 bg-yellow-500/20 text-yellow-100",
    };
  }

  return {
    label: value?.toUpperCase() || "ALERTA",
    icon: "🌦️",
    border: "border-sky-400/70",
    badge: "border-sky-400 bg-sky-500/20 text-sky-100",
  };
}

function formatWeatherDate(value: string | null) {
  if (!value) return "Sin dato";

  const date = new Date(value);

  if (!Number.isFinite(date.getTime())) {
    return "Sin dato";
  }

  return date.toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}
function displayCategory(category: string) {
  return category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : category;
}

function priorityLabel(priority: Priority) {
  return priority === "critical" ? "CRÍTICA" : priority === "high" ? "ALTA" : priority === "medium" ? "MEDIA" : "BAJA";
}

export default function MapaGrandePage() {
  const router = useRouter();
  const [reports, setReports] = useState<Report[]>([]);
  const [zones, setZones] = useState<Zone[]>([]);
  const [role, setRole] = useState("");
  const [ready, setReady] = useState(false);
  const [now, setNow] = useState(new Date());
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(null);
  const [alertCard, setAlertCard] = useState<AlertCard | null>(null);
  const [weatherProjection, setWeatherProjection] =
  useState<WeatherProjectionAlert | null>(null);
  const [lastSuccess, setLastSuccess] = useState<number | null>(null);
  const [connectionFailed, setConnectionFailed] = useState(false);
  const connection = connectionStatus(lastSuccess, connectionFailed, now.getTime());
  const loadingRef = useRef(false);
  const initializedRef = useRef(false);
  const seenIdsRef = useRef<Set<number>>(new Set());
  const [projectionQueue, setProjectionQueue] = useState<number[]>([]);
  const alertTimerRef = useRef<number | null>(null);
  const focusKeyRef = useRef(0);
  const lastProjectionCommandRef = useRef(0);

  const showOperationalAlert = useCallback(async (report: Report, manual = false) => {
    if (report.latitude === null || report.longitude === null) return;
    const priority = priorityOf(report);
    if (!manual && priority !== "high" && priority !== "critical") return;

    const generation = focusKeyRef.current = Math.max(Date.now(), focusKeyRef.current + 1);
    setFocusTarget({ latitude: report.latitude, longitude: report.longitude, radiusMeters: 1000, key: focusKeyRef.current });
    const institutional = role === "INSTITUTIONAL";
    setAlertCard({ report, priority, address: institutional ? "Sector aproximado" : "Obteniendo dirección…", area: institutional ? "La ubicación exacta está protegida." : "", manual });

    if (alertTimerRef.current) window.clearTimeout(alertTimerRef.current);
    alertTimerRef.current = window.setTimeout(() => {
      if (focusKeyRef.current !== generation) return;
      focusKeyRef.current += 1;
      setAlertCard(null);
      setFocusTarget(null);
    }, manual ? 120000 : 30000);

    if (!institutional) {
      try {
        const response = await fetch(`/api/reverse-geocode?lat=${encodeURIComponent(report.latitude)}&lon=${encodeURIComponent(report.longitude)}`, { cache: "no-store" });
        const data = await response.json();
        if (data?.success && generation === focusKeyRef.current) {
          setAlertCard((current) => current?.report.id === report.id ? { ...current, address: data.address || "Ubicación identificada", area: data.area || "" } : current);
        }
      } catch (error) {
        console.warn("No se pudo resolver la dirección de la alerta:", error);
      }
    }

  }, [role]);

  const load = useCallback(async () => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    try {
      const response = await fetch("/api/reports?monitor=1", { cache: "no-store", signal: AbortSignal.timeout(12000) });
      if (response.status === 401) { setReports([]); setAlertCard(null); setConnectionFailed(true); router.replace("/admin/login"); return; }
      const data = await response.json();
      if (!response.ok || !data.success || !Array.isArray(data.reports)) throw new Error("Respuesta de monitoreo inválida");
      setLastSuccess(Date.now());
      setConnectionFailed(false);
      const incoming: Report[] = data.reports;
      setReports(incoming);

      if (!initializedRef.current) {
        seenIdsRef.current = new Set(incoming.map((r) => r.id));
        initializedRef.current = true;
        return;
      }

      const newImportant = incoming
        .filter((r) => !seenIdsRef.current.has(r.id) && (priorityOf(r) === "high" || priorityOf(r) === "critical"))
        .sort((a, b) => {
          const pa = priorityOf(a) === "critical" ? 2 : 1;
          const pb = priorityOf(b) === "critical" ? 2 : 1;
          return pb - pa || new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
        });

      incoming.forEach((r) => seenIdsRef.current.add(r.id));
      setProjectionQueue(queue => [...new Set([...queue, ...newImportant.map(r => r.id)])]);
    } catch (error) { setConnectionFailed(true); console.error("Error actualizando mapa grande:", error); } finally { loadingRef.current = false; }
  }, [router]);

  useEffect(() => {
    let stopped = false;
    let timer: number | undefined;
    const identify = async () => {
      try {
        const r = await fetch("/api/admin/me", { cache: "no-store", signal: AbortSignal.timeout(12000) });
        if (stopped) return;
        if (r.status === 401) { router.replace("/admin/login"); return; }
        const d = await r.json();
        if (!r.ok || !d.success) throw new Error("Sesión no disponible");
        if (!stopped) { setZones(d.user?.zones ?? []); setRole(d.user?.role ?? ""); setReady(true); }
      } catch {
        if (!stopped) { setConnectionFailed(true); timer = window.setTimeout(identify, 5000); }
      }
    };
    void identify();
    return () => { stopped = true; if (timer !== undefined) window.clearTimeout(timer); };
  }, [router]);

  useEffect(() => {
    if (alertCard || projectionQueue.length === 0) return;
    const candidates = reports.filter(r => projectionQueue.includes(r.id) && r.latitude !== null && r.longitude !== null &&
      !["resuelta", "descartada"].includes(r.status) && ["high", "critical"].includes(priorityOf(r)));
    candidates.sort((a, b) => Number(priorityOf(b) === "critical") - Number(priorityOf(a) === "critical") || a.id - b.id);
    const next = candidates[0];
    setProjectionQueue(candidates.slice(1).map(r => r.id));
    if (next) void showOperationalAlert(next);
  }, [alertCard, projectionQueue, reports, showOperationalAlert]);

  useEffect(() => {
    if (!ready) return;
    void load();
    const id = window.setInterval(() => void load(), 3000);
    return () => window.clearInterval(id);
  }, [ready, load]);

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => () => { if (alertTimerRef.current) window.clearTimeout(alertTimerRef.current); }, []);

  const projectionReports = useMemo(() => {
    const nowMs = Date.now();
    return reports.filter((report) => {
      if (["resuelta", "resuelto", "descartada"].includes(report.status.toLowerCase().trim())) return false;
      const created = new Date(report.createdAt).getTime();
      if (!Number.isFinite(created)) return false;
      const ageMinutes = (nowMs - created) / 60000;
      const priority = priorityOf(report);
      const ttlMinutes = priority === "critical" ? 15 : priority === "high" ? 10 : 5;
      return ageMinutes <= ttlMinutes || alertCard?.report.id === report.id;
    });
  }, [reports, alertCard?.report.id, now]);

  useEffect(() => {
    if (!ready) return;
    const readProjectionCommand = () => {
      try {
        const raw = window.localStorage.getItem("alerta_otamendi_projection_focus_v1");
        if (!raw) return;
        const command = JSON.parse(raw) as { reportId?: number; timestamp?: number; expiresAt?: number };
        if (!command.reportId || !command.timestamp || command.timestamp <= lastProjectionCommandRef.current) return;
        if (command.expiresAt && command.expiresAt < Date.now()) return;
        const report = reports.find((item) => item.id === command.reportId);
        if (!report) return;
        lastProjectionCommandRef.current = command.timestamp;
        void showOperationalAlert(report, true);
      } catch (error) {
        console.warn("No se pudo leer el comando de proyección:", error);
      }
    };
    readProjectionCommand();
    const onStorage = (event: StorageEvent) => {
      if (event.key === "alerta_otamendi_projection_focus_v1") readProjectionCommand();
    };
    window.addEventListener("storage", onStorage);
    const interval = window.setInterval(readProjectionCommand, 1000);
    return () => { window.removeEventListener("storage", onStorage); window.clearInterval(interval); };
  }, [ready, reports, showOperationalAlert]);
  useEffect(() => {
    if (!ready) return;
    return watchWeatherProjection(setWeatherProjection);
  }, [ready]);

  if (!ready) return <main className="flex min-h-screen items-center justify-center bg-slate-950 text-white">{connectionFailed ? "Sin conexión · reintentando…" : "Cargando mapa operativo…"}</main>;

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-slate-950">
      <MapaAlertas reports={projectionReports} mode="admin" heightClassName="h-screen" monitorZones={zones} kioskMode focusTarget={focusTarget} privacyMode={role === "INSTITUTIONAL"} />

      {alertCard && (
        <aside className="pointer-events-none absolute left-4 top-4 z-[1100] w-[min(390px,calc(100vw-32px))] rounded-2xl border border-red-400/60 bg-slate-950/80 p-4 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-[10px] font-black uppercase tracking-[0.2em] text-red-300">{alertCard.manual ? "📺 Alerta seleccionada por operador" : "🚨 Nueva alerta operativa"}</div>
              <div className="mt-1 text-lg font-black">Reporte #{alertCard.report.id}</div>
            </div>
            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${alertCard.priority === "critical" ? "border-red-400 bg-red-500/25 text-red-200" : "border-orange-400 bg-orange-500/25 text-orange-200"}`}>
              {priorityLabel(alertCard.priority)}
            </span>
          </div>
          <div className="mt-3 text-sm font-bold">{displayCategory(alertCard.report.category)}</div>
          <div className="mt-2 rounded-xl border border-slate-700/70 bg-black/20 p-3">
            <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">📍 Dirección</div>
            <div className="mt-1 text-sm font-semibold">{alertCard.address}</div>
            {alertCard.area && <div className="mt-1 text-[11px] text-slate-400">{alertCard.area}</div>}
          </div>
          <p className="mt-3 line-clamp-3 text-xs leading-5 text-slate-200">{alertCard.report.aiSummary || alertCard.report.description || "Sin descripción adicional."}</p>
          <div className="mt-3 flex items-center justify-between text-[10px] text-slate-400">
            <span>{new Date(alertCard.report.createdAt).toLocaleString("es-AR")}</span>
            <span>{alertCard.manual ? "Fijada por operador · 2 min" : "Vista destacada · 30 s"}</span>
          </div>
        </aside>
      )}
{weatherProjection && (() => {
  const weatherStyle =
    weatherSeverityInfo(
      weatherProjection.severity
    );

  return (
    <aside
      className={`pointer-events-none absolute bottom-5 left-5 z-[1150] w-[min(680px,calc(100vw-40px))] rounded-3xl border-2 ${weatherStyle.border} bg-slate-950/90 p-5 text-white shadow-2xl backdrop-blur-lg`}
    >
      <div className="flex items-start justify-between gap-4">

        <div>
          <div className="text-xs font-black uppercase tracking-[0.2em] text-sky-300">
            🌦️ Servicio Meteorológico Nacional
          </div>

          <div className="mt-2 text-2xl font-black">
            {weatherStyle.icon}{" "}
            {weatherProjection.event}
          </div>
        </div>

        <span
          className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-black ${weatherStyle.badge}`}
        >
          {weatherStyle.label}
        </span>

      </div>

      {weatherProjection.headline && (
        <p className="mt-3 text-base font-bold leading-6 text-slate-100">
          {weatherProjection.headline}
        </p>
      )}

      {weatherProjection.areaDescription && (
        <div className="mt-3 rounded-2xl border border-slate-700/70 bg-black/20 p-3">
          <div className="text-[10px] font-black uppercase tracking-wider text-slate-400">
            📍 Zona afectada
          </div>

          <div className="mt-1 text-sm font-semibold text-slate-200">
            {weatherProjection.areaDescription}
          </div>
        </div>
      )}

      {weatherProjection.description && (
        <p className="mt-3 line-clamp-4 text-sm leading-6 text-slate-200">
          {weatherProjection.description}
        </p>
      )}

      {weatherProjection.instruction && (
        <div className="mt-3 rounded-2xl border border-sky-500/20 bg-sky-950/25 p-3 text-sm leading-5 text-slate-200">
          <span className="font-black text-sky-200">
            Recomendación oficial:
          </span>{" "}
          {weatherProjection.instruction}
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-slate-700/60 pt-3 text-xs text-slate-400">

        <span>
          Inicio:{" "}
          <b className="text-slate-200">
            {formatWeatherDate(
              weatherProjection.onsetAt
            )}
          </b>
        </span>

        <span>
          Vigente hasta:{" "}
          <b className="text-slate-200">
            {formatWeatherDate(
              weatherProjection.expiresAt
            )}
          </b>
        </span>

      </div>
    </aside>
  );
})()} 
      <div className="pointer-events-none absolute right-4 top-4 z-[1000] flex items-center gap-2">
        <div className="rounded-xl border border-slate-700/80 bg-slate-950/90 px-3 py-2 text-right text-white shadow-xl backdrop-blur">
          <div className="text-sm font-black">{now.toLocaleTimeString("es-AR")}</div>
          <div role="status" className={`text-[10px] ${connection === "online" ? "text-emerald-400" : "text-amber-300 font-bold"}`}>{connection === "online" ? "● EN LÍNEA" : connection === "connecting" ? "● CONECTANDO" : "⚠ SIN SINCRONIZACIÓN"} · {projectionReports.length} visibles</div>
        </div>
        <button type="button" onClick={() => document.documentElement.requestFullscreen?.()} className="pointer-events-auto rounded-xl border border-slate-700 bg-slate-950/90 px-3 py-3 text-sm font-bold text-white shadow-xl hover:bg-slate-800" title="Pantalla completa">⛶</button>
      </div>
    </main>
  );
}
