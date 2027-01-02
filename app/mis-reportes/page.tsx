"use client";

import { useEffect, useState } from "react";
import { getOrCreateInstallationId } from "@/lib/citizenInstallation.mjs";
import { historyPage, splitReports } from "@/lib/citizenHistory.mjs";

type Report = {
  id: number;
  category: string;
  status: string;
  createdAt: string;
};

function estadoTexto(status: string) {
  if (status === "pendiente") return "Pendiente";
  if (status === "en_analisis") return "En análisis";
  if (status === "verificada") return "Verificada";
  if (status === "resuelta") return "Resuelta";
  if (status === "descartada") return "Descartada";
  return status;
}

function estadoClass(status: string) {
  if (status === "pendiente") return "bg-yellow-500/15 text-yellow-300 border-yellow-500/20";
  if (status === "en_analisis") return "bg-blue-500/15 text-blue-300 border-blue-500/20";
  if (status === "verificada") return "bg-violet-500/15 text-violet-300 border-violet-500/20";
  if (status === "resuelta") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/20";
  return "bg-slate-800 text-slate-300 border-slate-700";
}


export default function MisReportesPage() {
  const [reports, setReports] = useState<Report[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [needsAccount,setNeedsAccount]=useState(false);
  const [signedIn,setSignedIn]=useState(false);
  const [accountIds,setAccountIds]=useState<number[]>([]);
  const [refresh, setRefresh] = useState(0);
  const [tab, setTab] = useState<"active" | "history">("active");
  const [page, setPage] = useState(1);
  useEffect(() => {
    const controller = new AbortController();
    setLoading(true); setError(false); setNeedsAccount(false);
    async function load() {
      try {
        let saved: unknown = [];
        try { saved = JSON.parse(localStorage.getItem("mis_reportes") || "[]"); } catch { /* Account history still works without local storage. */ }
        const ids = Array.isArray(saved) ? [...new Set(saved.filter((id: unknown) => typeof id === "number" && Number.isInteger(id) && id > 0))].slice(-100) : [];

        const response = await fetch("/api/reports/mine", { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ids, installationId: getOrCreateInstallationId() }), signal: controller.signal });
        const data = await response.json();
        if (data.code === "ACCOUNT_REQUIRED" || data.code === "ACCOUNT_SUSPENDED") { setNeedsAccount(true); setReports([]); return; }
        if (!response.ok || !data.success || !Array.isArray(data.reports)) throw new Error("No se pudieron cargar los reportes");
        if (controller.signal.aborted) return;
        const received: Report[] = data.reports;
        setSignedIn(Boolean(data.signedIn)); setAccountIds(data.accountReportIds || []);
        setReports(received);
        if (refresh === 0) {
          const groups = splitReports(received);
          setTab(groups.active.length || !groups.history.length ? "active" : "history");
        }
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { if (!controller.signal.aborted) setLoading(false); }
    }
    void load();
    return () => controller.abort();
  }, [refresh]);

  const groups = splitReports(reports);
  const selected = groups[tab];
  const current = historyPage(selected, page);
  function changeTab(next: "active" | "history") { setTab(next); setPage(1); }
  return <main className="min-h-dvh bg-slate-950 text-white">
    <div className="mx-auto max-w-2xl px-3 py-3 sm:px-5">
      <header className="flex items-center gap-3">
        <a href="/" aria-label="Volver al inicio" className="grid h-11 w-11 shrink-0 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-xl">←</a>
        <div className="min-w-0 flex-1"><h1 className="text-xl font-black">Mis reportes</h1><p className="text-xs text-slate-400">{signedIn ? "Cuenta y reportes anteriores del dispositivo" : "Enviados desde este dispositivo"}</p></div>
        <button disabled={loading} onClick={() => setRefresh(v => v + 1)} className="min-h-11 rounded-xl border border-slate-700 bg-slate-900 px-3 text-xs font-bold disabled:opacity-50">↻ Actualizar</button>
      </header>
      <div className="mt-4 grid grid-cols-2 gap-2" aria-label="Estado de reportes">
        {(["active", "history"] as const).map(t => <button key={t} aria-pressed={tab === t} onClick={() => changeTab(t)} className={`min-h-11 rounded-xl border px-3 text-sm font-bold ${tab === t ? "border-sky-400/60 bg-sky-900/60 text-sky-100" : "border-slate-700 bg-slate-900 text-slate-300"}`}>{t === "active" ? "Activos" : "Historial"} · {groups[t].length}</button>)}
      </div>
      {loading && <p role="status" className="mt-4 text-sm text-slate-400">Cargando reportes…</p>}
      {needsAccount && <a href="/cuenta?volver=reportes" className="mt-3 block rounded-xl bg-sky-900 p-3 text-center text-sm font-bold">Ingresar con correo para consultar tus reportes</a>}
      {error && <p role="alert" className="mt-3 rounded-xl border border-amber-500/40 bg-amber-950/40 p-3 text-sm text-amber-100">No pudimos actualizar tus reportes. Reintentá cuando tengas conexión.</p>}
      {!loading && !error && !needsAccount && !selected.length && <div className="mt-3 rounded-xl border border-slate-800 bg-slate-900 p-5 text-center text-sm text-slate-400">{tab === "active" ? "No tenés reportes activos." : "No tenés reportes finalizados."}</div>}
      <section className="mt-3 space-y-2" aria-label={tab === "active" ? "Reportes activos" : "Historial de reportes"}>
        {current.items.map((report: Report) => <article key={report.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
          <div className="min-w-0"><h2 className="text-sm font-bold">{report.category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : report.category}</h2>
          {signedIn && <span className="text-[10px] text-slate-400">{accountIds.includes(report.id)?"De tu cuenta":"Historial del dispositivo"}</span>}
          <p className="mt-1 text-xs text-slate-400">#{report.id} · {new Date(report.createdAt).toLocaleString("es-AR", { dateStyle: "short", timeStyle: "short" })}</p></div>
          <span className={`shrink-0 rounded-lg border px-2 py-1 text-xs font-bold ${estadoClass(report.status)}`}>{estadoTexto(report.status)}</span>
        </article>)}
      </section>
      {current.pages > 1 && <nav aria-label="Páginas del historial" className="mt-4 flex items-center justify-between gap-2">
        <button disabled={current.page <= 1} onClick={() => setPage(current.page - 1)} className="min-h-11 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold disabled:opacity-40">← Anterior</button>
        <span className="text-xs text-slate-300">{current.page} de {current.pages}</span>
        <button disabled={current.page >= current.pages} onClick={() => setPage(current.page + 1)} className="min-h-11 rounded-xl border border-slate-700 bg-slate-900 px-3 text-sm font-bold disabled:opacity-40">Siguiente →</button>
      </nav>}
    </div>
  </main>;
}
