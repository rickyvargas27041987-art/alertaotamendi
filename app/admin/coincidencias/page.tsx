"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";

type Target = {
  id: number;
  type: "PERSON" | "VEHICLE";
  title: string;
  reason: string;
  imageUrl: string | null;
  province: string | null;
  district: string | null;
  locality: string | null;
};

type Match = {
  id: number;
  trackingTargetId: number;
  reportId: number;
  confidence: number;
  reason: string;
  status: string;
  reportImageUrl: string | null;
  reportCategory: string;
  reportProvince: string | null;
  reportDistrict: string | null;
  reportLocality: string | null;
  outsideJurisdiction: boolean;
  canReview: boolean;
  unread: boolean;
  unreadOrigin: boolean;
  unreadDestination: boolean;
  canSeeReportImage: boolean;
  canSeeTargetImage: boolean;
  routing: "origin" | "destination" | "both";
  createdAt: string;
  target: Target | null;
};

export default function CoincidenciasPage() {
  const router = useRouter();
  const [matches, setMatches] = useState<Match[]>([]);
  const [status, setStatus] = useState("pendiente");
  useEffect(()=>{if(new URLSearchParams(window.location.search).has("avisos"))setStatus("avisos");},[]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function load(selectedStatus = status, selectedPage = page, quiet = false, signal?: AbortSignal) {
    if (!quiet) setLoading(true);
    setError("");

    try {
      const response = await fetch(
        `/api/admin/tracking-matches?status=${encodeURIComponent(selectedStatus)}&page=${selectedPage}`,
        { cache: "no-store", signal }
      );
      const data = await response.json();
      if (signal?.aborted) return;

      if (response.status === 401) {
        router.push("/admin/login");
        return;
      }

      if (!response.ok || !data.success) {
        setError(data.error || "No se pudieron cargar las coincidencias.");
        return;
      }

      setMatches(Array.isArray(data.matches) ? data.matches : []);
      setTotal(Number(data.total)||0);
    } catch {
      if(!signal?.aborted) setError("No se pudo conectar con el Centro de Monitoreo.");
    } finally {
      if(!signal?.aborted&&!quiet) setLoading(false);
    }
  }

  useEffect(() => {
    const controller=new AbortController();
    let pending=false;
    const refresh=async(quiet=false)=>{if(pending||document.hidden)return;pending=true;try{await load(status,page,quiet,controller.signal);}finally{pending=false;}};
    void refresh();
    const timer=window.setInterval(()=>void refresh(true),10000);
    return()=>{controller.abort();window.clearInterval(timer);};
  }, [status,page]);

  async function review(match: Match, nextStatus: "confirmada" | "descartada") {
    const question =
      nextStatus === "confirmada"
        ? "¿Confirmás que esta coincidencia merece seguimiento operativo?"
        : "¿Querés descartar esta coincidencia?";

    if (!window.confirm(question)) return;

    setBusyId(match.id);
    setError("");

    try {
      const response = await fetch("/api/admin/tracking-matches", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: match.id, status: nextStatus }),
      });

      const data = await response.json();
      if (!response.ok || !data.success) {
        setError(data.error || "No se pudo actualizar la coincidencia.");
        return;
      }

      await load(status);
    } catch {
      setError("No se pudo actualizar la coincidencia.");
    } finally {
      setBusyId(null);
    }
  }

  async function acknowledge(match: Match,side:"origin"|"destination") {
    setBusyId(match.id); setError("");
    try {
      const response=await fetch("/api/admin/tracking-matches",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify({id:match.id,action:"ack",side})});
      const data=await response.json();
      if(!response.ok||!data.success)throw new Error(data.error||"No se pudo registrar la recepción.");
      await load(status);
    }catch(e){setError(e instanceof Error?e.message:"No se pudo registrar.");}finally{setBusyId(null);}
  }

  const term = search.trim().toLocaleLowerCase("es-AR");
  const visibleMatches = matches.filter((match) => !term || [match.target?.title, match.reportCategory, match.reportLocality, match.reportDistrict, match.reportProvince, match.reason, String(match.reportId)].some((value) => value?.toLocaleLowerCase("es-AR").includes(term)));

  return (
    <main className="min-h-screen bg-slate-950 text-white">
      <div className="ops-page mx-auto max-w-[1920px]">
        <header className="ops-heading rounded-2xl border border-slate-800 bg-slate-900/80">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.2em] text-amber-400">
              Centro de Monitoreo
            </p>
            <h1 className="text-xl font-black">⚠️ Coincidencias de seguimiento</h1>
            <p className="text-xs text-slate-400">
              Comparación nacional sin filtro de jurisdicción. Avisos al centro de origen y al del reporte. Revisión humana obligatoria.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <a href="/admin/mascotas" className="ops-button rounded-xl border border-teal-600 bg-teal-950/30 font-bold text-teal-200">🐾 Coincidencias de mascotas</a>
            <button
              type="button"
              onClick={() => router.push("/admin/seguimientos")}
              className="ops-button rounded-xl border border-cyan-700 bg-cyan-950/30 font-bold text-cyan-200"
            >
              🎯 Seguimientos
            </button>
            <button
              type="button"
              onClick={() => router.push("/admin")}
              className="ops-button rounded-xl border border-slate-700 bg-slate-950 font-bold"
            >
              ← Volver al monitoreo
            </button>
          </div>
        </header>

        <section className="ops-toolbar">
          {[
            ["avisos", "Avisos sin leer"],
            ["pendiente", "Pendientes"],
            ["confirmada", "Confirmadas"],
            ["descartada", "Descartadas"],
            ["todos", "Todas"],
          ].map(([value, label]) => (
            <button
              key={value}
              aria-pressed={status === value}
              onClick={() => { setSearch(""); setPage(1); setStatus(value); }}
              className={`rounded-xl border px-4 py-2 text-sm font-bold ${
                status === value
                  ? "border-amber-400 bg-amber-500/15 text-amber-200"
                  : "border-slate-800 bg-slate-900 text-slate-400"
              }`}
            >
              {label}
            </button>
          ))}
          <input aria-label="Buscar coincidencias" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar reporte, referencia o localidad" className="ops-search flex-1 rounded-lg border border-slate-700 bg-slate-950 text-sm" />
          <span className="text-xs text-slate-400">{loading ? "Cargando..." : `${visibleMatches.length} en esta página`}</span>
          <button type="button" disabled={loading} onClick={() => void load(status)} className="ops-button rounded-lg border border-slate-700 bg-slate-900 font-bold disabled:opacity-50">↻ Actualizar</button>
        </section>

        {error && (
          <div role="alert" className="ops-notice rounded-xl border border-red-800 bg-red-950/30 text-sm text-red-200">
            {error}
          </div>
        )}

        <section aria-label="Resultados de coincidencias" className="ops-pane ops-compact ops-fill rounded-2xl border border-slate-800 bg-slate-900/60"><div className="ops-scroll">
        {loading ? (
          <div className="mt-4 rounded-3xl border border-slate-800 bg-slate-900 p-10 text-center text-slate-500">
            Cargando coincidencias…
          </div>
        ) : visibleMatches.length === 0 ? (
          <div className="mt-4 rounded-3xl border border-slate-800 bg-slate-900 p-10 text-center">
            <p className="text-4xl">✓</p>
            <p className="mt-3 font-black">{search.trim() ? "No hay coincidencias para esta búsqueda." : "No hay coincidencias en esta sección."}</p>
            <p className="mt-1 text-sm text-slate-500">
              El sistema seguirá comparando automáticamente los nuevos reportes de todo el país.
            </p>
          </div>
        ) : (
          <div className="grid gap-2 lg:grid-cols-2">
            {visibleMatches.map((match) => (
              <article
                key={match.id}
                className="rounded-xl border border-amber-500/25 bg-slate-950 p-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-xs font-black uppercase tracking-wider text-amber-400">
                      Posible coincidencia
                    </p>
                    <h2 className="mt-1 text-xl font-black">
                      {match.target?.type === "PERSON" ? "👤" : "🚗"} {match.target?.title || `Seguimiento #${match.trackingTargetId}`}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      Reporte #{match.reportId} · {match.reportCategory}
                    </p>
                  </div>

                  <div className="rounded-2xl bg-amber-500/10 px-4 py-2 text-right">
                    <p className="text-xs text-amber-300">SIMILITUD</p>
                    <p title="Puntuación de similitud orientativa; no verifica identidad" className="text-2xl font-black text-amber-200">
                      {Math.round(match.confidence * 100)}%
                    </p>
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-2 gap-3">
                  <div>
                    <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Referencia</p>
                    {match.target?.imageUrl ? (
                      <img
                        src={match.target.imageUrl}
                        alt="Referencia"
                        className="ops-match-image w-full rounded-xl border border-slate-700 bg-black object-contain"
                      />
                    ) : (
                      <div className="ops-match-image flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-4xl">
                        {!match.canSeeTargetImage ? <span className="p-2 text-center text-xs text-slate-400">Referencia reservada al centro de origen</span> : match.target?.type === "PERSON" ? "👤" : "🚗"}
                      </div>
                    )}
                  </div>

                  <div>
                    <p className="mb-2 text-[10px] font-bold uppercase text-slate-500">Nuevo reporte</p>
                    {match.reportImageUrl ? (
                      <img
                        src={match.reportImageUrl}
                        alt="Nuevo reporte"
                        className="ops-match-image w-full rounded-xl border border-slate-700 bg-black object-contain"
                      />
                    ) : (
                      <div className="ops-match-image flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-950 text-4xl">
                        {!match.canSeeReportImage ? <span className="p-2 text-center text-xs text-slate-400">Evidencia reservada al centro del reporte</span> : "📍"}
                      </div>
                    )}
                  </div>
                </div>

                {match.outsideJurisdiction && (
                  <div className="mt-4 rounded-2xl border border-violet-500/30 bg-violet-950/30 p-3 text-sm font-bold text-violet-200">
                    🌎 Coincidencia interjurisdiccional · {match.routing==="origin"?"Tu búsqueda, reporte en otra zona":match.routing==="destination"?"Reporte de tu zona, búsqueda de otro centro":"Ambas zonas"}
                    <p className="mt-1 text-xs font-normal">Origen de la búsqueda: {[match.target?.locality,match.target?.district,match.target?.province].filter(Boolean).join(" · ")||"Sin jurisdicción"}</p>
                  </div>
                )}

                <div className="mt-4 rounded-2xl border border-slate-800 bg-slate-950 p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Ubicación informada
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-200">
                    {[match.reportLocality, match.reportDistrict, match.reportProvince]
                      .filter(Boolean)
                      .join(" · ") || "Jurisdicción todavía no disponible"}
                  </p>

                  <p className="mt-4 text-xs font-bold uppercase tracking-wider text-slate-500">
                    Motivo de la coincidencia
                  </p>
                  <p className="mt-1 text-sm leading-6 text-slate-300">
                    {match.reason}
                  </p>
                </div>

                {match.unreadOrigin && <button disabled={busyId===match.id} onClick={()=>void acknowledge(match,"origin")} className="mt-3 w-full rounded-xl border border-violet-500 bg-violet-950 p-2 text-sm font-bold text-violet-100 disabled:opacity-50">✓ Recibido · centro de origen</button>}
                {match.unreadDestination && <button disabled={busyId===match.id} onClick={()=>void acknowledge(match,"destination")} className="mt-3 w-full rounded-xl border border-violet-500 bg-violet-950 p-2 text-sm font-bold text-violet-100 disabled:opacity-50">✓ Recibido · centro del reporte</button>}
                {match.status === "pendiente" && !match.canReview && <p className="mt-3 rounded-lg border border-slate-700 p-2 text-xs text-slate-300">El centro que inició el seguimiento debe revisar la coincidencia. Coordiná la verificación por los canales operativos.</p>}
                {match.status === "pendiente" && match.canReview && (
                  <div className="mt-4 grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={busyId === match.id}
                      onClick={() => void review(match, "descartada")}
                      className="rounded-2xl border border-slate-700 bg-slate-800 py-3 font-black text-slate-200 disabled:opacity-50"
                    >
                      ✕ Descartar
                    </button>
                    <button
                      type="button"
                      disabled={busyId === match.id}
                      onClick={() => void review(match, "confirmada")}
                      className="rounded-2xl bg-emerald-600 py-3 font-black disabled:opacity-50"
                    >
                      ✓ Confirmar
                    </button>
                  </div>
                )}
              </article>
            ))}
          </div>
        )}
        </div><div className="flex items-center justify-between gap-2 border-t border-slate-800 p-2 text-xs"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-40">← Anterior</button><span>Página {page} de {Math.max(1,Math.ceil(total/100))}</span><button disabled={page*100>=total} onClick={()=>setPage(p=>p+1)} className="rounded-lg border border-slate-700 px-3 py-2 disabled:opacity-40">Siguiente →</button></div></section>
      </div>
    </main>
  );
}
