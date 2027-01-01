"use client";
import { useEffect, useState } from "react";
type Log = { id: number; actorName: string; actorUsername: string; action: string; details: string | null; reportId: number | null; createdAt: string };
export default function Auditoria() {
  const [logs, setLogs] = useState<Log[]>([]);
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  async function load() {
    setLoading(true); setError("");
    try {
      const response = await fetch("/api/admin/audit", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.success) { setLogs([]); setError(data.error || "No se pudo cargar la auditoría."); return; }
      setLogs(Array.isArray(data.logs) ? data.logs : []);
    } catch { setError("No se pudo conectar con el Centro de Monitoreo."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  const term = search.trim().toLocaleLowerCase("es-AR");
  const visibleLogs = logs.filter((l) => !term || [l.actorName, l.actorUsername, l.action, l.details, String(l.reportId ?? "")].some((value) => value?.toLocaleLowerCase("es-AR").includes(term)));
  return <main className="min-h-screen bg-slate-950 text-white"><div className="ops-page mx-auto max-w-[1920px]">
    <header className="ops-heading rounded-2xl border border-slate-800 bg-slate-900/80"><div><p className="text-xs font-bold uppercase tracking-widest text-red-400">Seguridad</p><h1 className="text-xl font-black">Auditoría</h1></div><a href="/admin/usuarios" className="ops-button rounded-xl border border-slate-700">← Usuarios</a></header>
    <section className="ops-toolbar"><input aria-label="Buscar auditoría" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar operador, acción o reporte" className="ops-search flex-1 min-w-0 rounded-lg border border-slate-700 bg-slate-950" /><span className="text-xs text-slate-400">{visibleLogs.length} registros</span><button type="button" disabled={loading} onClick={() => void load()} className="ops-button rounded-lg border border-slate-700 bg-slate-900 disabled:opacity-50">↻ Actualizar</button></section>
    {error && <p role="alert" className="ops-notice rounded-xl border border-red-800 bg-red-950/40 text-red-200">{error}</p>}
    <section className="ops-pane ops-fill rounded-2xl border border-slate-800 bg-slate-900/70">
      <div className="ops-scroll">
        {loading ? <p className="p-4 text-sm text-slate-400">Cargando auditoría…</p> : visibleLogs.length === 0 ? <p className="p-4 text-sm text-slate-400">No hay registros en esta vista.</p> : <table className="ops-audit-table w-full text-left text-xs"><thead><tr><th>Operador</th><th>Acción / reporte</th><th>Detalle</th><th>Fecha y hora</th></tr></thead><tbody>{visibleLogs.map(l => <tr key={l.id}><td><b>{l.actorName}</b><br/><span className="text-slate-400">@{l.actorUsername}</span></td><td className="text-red-300">{l.action}{l.reportId ? ` · Reporte #${l.reportId}` : ""}</td><td className="text-slate-300">{l.details || "—"}</td><td className="text-slate-400">{new Date(l.createdAt).toLocaleString("es-AR")}</td></tr>)}</tbody></table>}
      </div>
    </section>
  </div></main>;
}
