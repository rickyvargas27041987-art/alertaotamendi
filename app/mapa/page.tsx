"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { CommunityMarker, CommunityPosition } from "../components/CommunityMapLeaflet";
import { approximatePosition, isRecent, distanceKm, COMMUNITY_RADIUS_KM, COMMUNITY_MINUTES } from "@/lib/communityMap.mjs";

const CommunityMap = dynamic(() => import("../components/CommunityMapLeaflet"), { ssr: false, loading: () => <p className="p-8 text-center text-slate-400">Cargando mapa…</p> });

export default function MapaPublicoPage() {
  const [position, setPosition] = useState<CommunityPosition | null>(null);
  const [locationError, setLocationError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [markers, setMarkers] = useState<CommunityMarker[]>([]);
  const [updated, setUpdated] = useState<number | null>(null);
  const [error, setError] = useState(false);
  const [limited, setLimited] = useState(false);
  const [now, setNow] = useState(Date.now);

  useEffect(() => {
    let alive = true;
    if (!navigator.geolocation) { setLocationError("Tu dispositivo no permite obtener la ubicación."); return; }
    function locate() {
      navigator.geolocation.getCurrentPosition(result => {
        if (!alive) return;
        const next = approximatePosition(result.coords.latitude, result.coords.longitude);
        if (!next) return;
        setLocationError("");
        setPosition(prev => prev?.latitude === next.latitude && prev?.longitude === next.longitude ? prev : next);
      }, () => {
        if (!alive) return;
        setPosition(null);
        setLocationError("Permití el acceso a tu ubicación y activá el GPS para ver los avisos de tu zona.");
      }, { enableHighAccuracy: false, timeout: 15_000, maximumAge: 30_000 });
    }
    locate();
    const timer = window.setInterval(() => { if (!document.hidden) locate(); }, 60_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, [attempt]);

  useEffect(() => {
    setMarkers([]); setUpdated(null); setError(false); setLimited(false);
    if (!position) return;
    const controller = new AbortController();
    let busy = false;
    async function load() {
      if (busy || controller.signal.aborted) return;
      busy = true;
      try {
        const response = await fetch("/api/community-map", { method: "POST", credentials: "omit", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify(position), signal: controller.signal });
        const data = await response.json();
        if (!response.ok || !data.success || !Array.isArray(data.markers)) throw new Error("Mapa no disponible");
        if (controller.signal.aborted) return;
        setMarkers(data.markers); setUpdated(Date.now()); setNow(Date.now()); setError(false); setLimited(Boolean(data.limited));
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { busy = false; }
    }
    void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 20_000);
    const resume = () => { if (!document.hidden) void load(); };
    document.addEventListener("visibilitychange", resume);
    return () => { controller.abort(); window.clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [position]);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 5_000);
    return () => window.clearInterval(timer);
  }, []);
  const visible = position ? markers.filter(m => isRecent(m.createdAt, now) && distanceKm(position, m) <= COMMUNITY_RADIUS_KM) : [];

  return <main className="mx-auto flex min-h-dvh max-w-6xl flex-col gap-3 bg-slate-950 px-3 py-3 text-white sm:px-5">
    <header className="flex items-center gap-3">
      <a href="/" aria-label="Volver al inicio" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-xl">←</a>
      <div><h1 className="text-xl font-black">Mapa comunitario</h1><p className="text-xs text-slate-400">Últimos {COMMUNITY_MINUTES} min · {COMMUNITY_RADIUS_KM} km de tu ubicación</p></div>
    </header>
    <div role="status" className="rounded-xl border border-slate-800 bg-slate-900 px-3 py-2 text-sm">
      {!position ? (locationError || "Buscando tu ubicación…") : error ? "⚠️ No se pudo actualizar. Los avisos pueden estar incompletos." : updated === null ? "Buscando avisos cercanos…" : visible.length ? `${visible.length} aviso(s) reciente(s) en tu zona${limited ? " · Vista limitada" : ""}` : "Sin avisos recientes en tu zona"}
      {position && updated !== null && <p className="mt-1 text-xs text-slate-400">Actualizado: {new Date(updated).toLocaleTimeString("es-AR", { hour: "2-digit", minute: "2-digit" })}</p>}
    </div>
    {position ? <section className="relative isolate h-[calc(100dvh-165px)] min-h-[280px] overflow-hidden rounded-2xl border border-slate-700"><CommunityMap position={position} markers={visible} /></section> :
      <section className="grid min-h-[300px] flex-1 place-items-center rounded-2xl border border-slate-800 bg-slate-900 p-6 text-center text-slate-300">{locationError ? <div><p>📍 Ubicación no disponible</p><button className="mt-4 min-h-11 rounded-xl bg-sky-600 px-4 font-bold text-white" onClick={() => { setLocationError(""); setAttempt(a => a + 1); }}>Reintentar ubicación</button></div> : "Obteniendo ubicación automáticamente…"}</section>}
    <p className="pb-2 text-center text-xs leading-5 text-slate-400">Ubicaciones aproximadas. Un mapa sin avisos no garantiza que la zona sea segura.</p>
  </main>;
}
