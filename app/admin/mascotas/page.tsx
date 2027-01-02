"use client";
import { useEffect, useState } from "react";

type Pet = { reportId: number; kind: "lost" | "found"; phone: string; lastScanAt: string | null; report: { id: number; description: string; imageUrl: string; status: string; locality: string | null; district: string | null; province: string | null; createdAt: string } };
type Match = { id: number; confidence: number; reason: string; method: string; status: string; lost: Pet; found: Pet };
function PetCard({ pet, scan, busy }: { pet: Pet; scan?: () => void; busy?: boolean }) {
  return <article className="flex min-w-0 gap-3 rounded-xl border border-slate-700 bg-slate-950 p-3">
    {pet.report.imageUrl && <a href={pet.report.imageUrl} target="_blank" rel="noopener noreferrer" className="shrink-0"><img src={pet.report.imageUrl} alt="Foto de mascota" className="h-28 w-28 rounded-lg bg-black object-contain" /></a>}
    <div className="min-w-0 flex-1 space-y-1">
      <div className="flex flex-wrap items-center gap-2"><span className={`rounded-md px-2 py-0.5 text-xs font-bold ${pet.kind === "lost" ? "bg-amber-950 text-amber-200" : "bg-teal-950 text-teal-200"}`}>{pet.kind === "lost" ? "Perdida" : "Encontrada"}</span><span className="text-xs text-slate-400">#{pet.reportId} · {pet.report.status}</span></div>
      <p className="break-words text-sm text-white">{pet.report.description}</p>
      <p className="text-xs text-slate-400">{[pet.report.locality, pet.report.district, pet.report.province].filter(Boolean).join(" · ")} · {new Date(pet.report.createdAt).toLocaleString("es-AR")}</p>
      <div className="flex flex-wrap items-center gap-2"><a href={"tel:" + pet.phone} className="rounded-lg bg-teal-950 px-2 py-1.5 text-sm font-bold text-teal-200">☎ {pet.phone}</a>{scan && <a href={`/admin/buscados?type=pet&id=${pet.reportId}`} className="rounded-lg border border-teal-700 px-2 py-1.5 text-xs font-bold text-teal-200">🔎 Publicar en Buscados</a>}{scan && <button disabled={busy} onClick={scan} className="rounded-lg border border-slate-600 px-2 py-1.5 text-xs font-bold disabled:opacity-50">{busy ? "Procesando…" : "Buscar coincidencias"}</button>}</div>
    </div>
  </article>;
}
export default function MascotasPage() {
  const [pets, setPets] = useState<Pet[]>([]);
  const [matches, setMatches] = useState<Match[]>([]);
  const [focus, setFocus] = useState<Pet | null>(null);
  const [status, setStatus] = useState("active");
  const [matchStatus, setMatchStatus] = useState("pending");
  const [page, setPage] = useState(1);
  const [count, setCount] = useState(0);
  const [refresh, setRefresh] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"reports" | "matches">("matches");
  useEffect(() => { if (new URLSearchParams(window.location.search).has("reporte")) setTab("reports"); }, []);
  useEffect(() => {
    const controller = new AbortController();
    let pending = false;
    let visible = true;
    const reportId = new URLSearchParams(window.location.search).get("reporte");

    async function load() {
      if (pending) return; pending = true;
      try {
        const response = await fetch("/api/admin/mascotas?" + new URLSearchParams({ page: String(page), status, matchStatus, reporte: reportId || "" }), { cache: "no-store", signal: controller.signal });
        const data = await response.json();
        if (!visible) return;
        if (!response.ok || !data.success) { setPets([]); setMatches([]); setFocus(null); throw new Error(data.error || "Error de conexión"); }
        setPets(data.pets); setCount(data.count); setMatches(data.matches); setFocus(data.focus); setError("");
      } catch (e) { if (visible) setError(e instanceof Error ? e.message : "No se pudo actualizar."); }
      finally { pending = false; if (visible) setLoading(false); }
    }
    setLoading(true); void load();
    const timer = window.setInterval(() => { if (!document.hidden) void load(); }, 15_000);
    return () => { visible = false; controller.abort(); window.clearInterval(timer); };
  }, [page, status, matchStatus, refresh]);
  async function action(id: number, kind: string) {
    if (busy) return;
    if (kind !== "scan" && !window.confirm(kind === "confirmada" ? "¿Marcar coincidencia como revisada y compatible? No confirma identidad ni cierra reportes." : "¿Descartar esta posible coincidencia?")) return;
    setBusy(true); setNotice(""); setError("");
    try {
      const response = await fetch("/api/admin/mascotas", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ id, action: kind }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "Error.");
      setNotice(kind === "scan" ? data.cooldown ? "Esperá un minuto entre búsquedas." : data.scanned === 0 ? "No hay candidatos activos en la zona o falta jurisdicción." : `Comparados: ${data.scanned}. Sugerencias: ${data.matches}. ${data.visual ? "Comparación visual realizada." : "Comparación visual no disponible; se revisaron descripciones."}` : "Revisión guardada. Contactá a las personas para verificar el caso.");
      setRefresh(n => n+1);
    } catch (e) { setError(e instanceof Error ? e.message : "No se pudo completar."); }
    finally { setBusy(false); }
  }
  return <main className="min-h-screen bg-slate-950 p-3 text-white sm:p-4"><div className="mx-auto max-w-7xl space-y-3">
    <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3">
      <div><h1 className="text-xl font-black">🐾 Mascotas perdidas y encontradas</h1><p className="text-xs text-slate-400">Contacto reservado · revisión humana de coincidencias</p></div>
      <a href="/admin" className="rounded-lg border border-slate-700 px-3 py-2 text-sm font-bold">← Monitoreo</a>
    </header>
    <nav className="flex flex-wrap items-center gap-2">
      <button onClick={() => setTab("matches")} aria-pressed={tab === "matches"} className={`rounded-lg border px-3 py-2 text-sm font-bold ${tab==="matches"?"border-teal-400 bg-teal-950":"border-slate-700 bg-slate-900"}`}>Coincidencias</button>
      <button onClick={() => setTab("reports")} aria-pressed={tab === "reports"} className={`rounded-lg border px-3 py-2 text-sm font-bold ${tab==="reports"?"border-teal-400 bg-teal-950":"border-slate-700 bg-slate-900"}`}>Reportes</button>
      <button onClick={() => setRefresh(v=>v+1)} className="ml-auto rounded-lg border border-slate-700 px-3 py-2 text-sm">↻ Actualizar</button>
    </nav>
    {error && <p role="alert" className="rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>}
    {notice && <p role="status" className="rounded-lg bg-teal-950 p-3 text-sm text-teal-200">{notice}</p>}
    {loading && <p className="text-sm text-slate-400">Actualizando…</p>}
    {tab === "matches" ? <section className="space-y-3">
      <div className="flex items-center gap-2">{[["pending","Pendientes"],["reviewed","Revisadas"]].map(([key,label])=><button key={key} aria-pressed={matchStatus===key} onClick={()=>setMatchStatus(key)} className={`rounded-lg border px-3 py-2 text-sm ${matchStatus===key?"border-teal-400 bg-teal-950":"border-slate-700"}`}>{label}</button>)}<span className="ml-auto text-xs text-slate-400">{matches.length} coincidencias</span></div>
      {!matches.length && !loading && !error && <p className="rounded-xl border border-slate-800 bg-slate-900 p-6 text-center text-slate-400">{matchStatus==="pending"?"No hay coincidencias pendientes. Los nuevos reportes se comparan automáticamente.":"No hay coincidencias revisadas."}</p>}
      {matches.map(m => <article key={m.id} className="rounded-xl border border-teal-800 bg-slate-900 p-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2"><h2 className="font-bold">Posible coincidencia</h2><span className="rounded-lg bg-teal-950 px-2 py-1 text-xs text-teal-200">{m.method==="visual"?"Comparación visual IA · "+Math.round(m.confidence*100)+"% orientativo":"Similitud de descripciones"}</span></div>
        <p className="text-sm text-slate-300">{m.reason}</p>
        <div className="grid gap-2 md:grid-cols-2"><PetCard pet={m.lost}/><PetCard pet={m.found}/></div>
        {m.status === "pendiente" ? <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={()=>void action(m.id,"confirmada")} className="rounded-lg bg-teal-700 px-4 py-2 text-sm font-bold disabled:opacity-50">Compatible · revisar contacto</button><button disabled={busy} onClick={()=>void action(m.id,"descartada")} className="rounded-lg border border-slate-600 px-4 py-2 text-sm font-bold disabled:opacity-50">Descartar</button></div> : <p className="text-sm font-bold text-slate-300">Revisión: {m.status === "confirmada" ? "Compatible" : "Descartada"}</p>}
      </article>)}
    </section> : <section className="space-y-3">
      {focus && <div className="rounded-xl border border-teal-600 p-2"><p className="mb-2 text-sm font-bold text-teal-200">Reporte seleccionado</p><PetCard pet={focus} busy={busy} scan={()=>void action(focus.reportId,"scan")}/></div>}
      <div className="flex items-center gap-2">{[["active","Activos"],["closed","Finalizados"]].map(([key,label])=><button key={key} aria-pressed={status===key} onClick={()=>{setStatus(key);setPage(1);}} className={`rounded-lg border px-3 py-2 text-sm ${status===key?"border-teal-400 bg-teal-950":"border-slate-700"}`}>{label}</button>)}<span className="ml-auto text-xs text-slate-400">{count} reportes</span></div>
      <div className="grid gap-2 lg:grid-cols-2">{pets.map(p=><PetCard key={p.reportId} pet={p} busy={busy} scan={status==="active"?()=>void action(p.reportId,"scan"):undefined}/>)}</div>
      {!pets.length && !loading && !error && <p className="p-4 text-sm text-slate-400">No hay reportes en esta sección.</p>}
      <div className="flex justify-between items-center"><button disabled={page<=1} onClick={()=>setPage(p=>p-1)} className="rounded-lg border border-slate-700 p-2 text-sm disabled:opacity-40">← Anterior</button><span className="text-sm text-slate-400">Página {page}</span><button disabled={page*12>=count} onClick={()=>setPage(p=>p+1)} className="rounded-lg border border-slate-700 p-2 text-sm disabled:opacity-40">Siguiente →</button></div>
    </section>}
  </div></main>;
}
