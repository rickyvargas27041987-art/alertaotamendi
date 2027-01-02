"use client";
import { useCallback, useEffect, useRef, useState } from "react";

type Search = { id: string; category: string; title: string; description: string; locality: string | null; district: string; publishedAt: string; expiresAt: string };
export default function CommunitySearchGallery({ latitude, longitude, detailId, onOpen, onClose, accountRequired }: { accountRequired?: boolean; latitude: number | null; longitude: number | null; detailId: string | null; onOpen: (id: string) => void; onClose: () => void }) {
  const [items, setItems] = useState<Search[]>([]);
  const [zone, setZone] = useState("");
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const [error, setError] = useState("");
  const [all, setAll] = useState(false);
  const [selected, setSelected] = useState<Search | null>(null);
  const [tip, setTip] = useState("");
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [tipError, setTipError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const localPosition = useRef<{ latitude: number; longitude: number } | null>(null);
  const deepLinkHandled = useRef(false);
  const deepLinkRequested = useRef(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const load = useCallback(async (ask: boolean) => {
    if (pending.current) return;
    if (!ask && (latitude === null || longitude === null) && !localPosition.current) return;
    pending.current = true; setState("loading"); setError("");
    try {
      let lat = latitude ?? localPosition.current?.latitude ?? null, lon = longitude ?? localPosition.current?.longitude ?? null;
      if (ask || lat === null || lon === null) {
        const position = await new Promise<GeolocationPosition>((resolve, reject) => navigator.geolocation.getCurrentPosition(resolve, reject, { maximumAge: 60000, timeout: 12000 }));
        lat = position.coords.latitude; lon = position.coords.longitude;
        localPosition.current = {latitude:lat, longitude:lon};
      }
      const response = await fetch("/api/buscados", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ latitude: Math.round(lat! * 1000) / 1000, longitude: Math.round(lon! * 1000) / 1000 }), cache: "no-store", signal: AbortSignal.timeout(15000) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudieron cargar las búsquedas.");
      setItems(data.items); setZone(data.district); setState("ready");
    } catch (e) {
      setItems([]); setError(e instanceof Error ? e.message : "Activá la ubicación y reintentá."); setState("error");
    } finally { pending.current = false; }
  }, [latitude, longitude]);
  useEffect(() => { void load(false); }, [load]);
  useEffect(() => {
    if (latitude !== null && longitude !== null) return;
    let mounted = true;
    navigator.permissions?.query({name:"geolocation"}).then(permission => {
      if (mounted && permission.state === "granted") void load(true);
    }).catch(()=>{});
    return () => { mounted = false; };
  }, [load, latitude, longitude]);
  useEffect(() => {
    const resume = () => { if (!document.hidden && ((latitude !== null && longitude !== null) || localPosition.current)) void load(false); };
    const timer = window.setInterval(resume, 120000);
    document.addEventListener("visibilitychange", resume);
    return () => { window.clearInterval(timer); document.removeEventListener("visibilitychange", resume); };
  }, [load, latitude, longitude]);
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("buscados");
    if (!id) return;
    document.getElementById("buscados")?.scrollIntoView({ block: "start" });
    if (!deepLinkRequested.current && latitude === null && longitude === null) { deepLinkRequested.current = true; void load(true); }
    if (!deepLinkHandled.current && state === "ready") {
      const item = items.find(x=>x.id===id); deepLinkHandled.current=true;
      // Consume the deep link once so returning home does not reopen the same notice.
      const url = new URL(window.location.href);
      url.searchParams.delete("buscados");
      if (url.hash === "#buscados") url.hash = "";
      window.history.replaceState(window.history.state, "", url);
      if(item) open(item);
    }
  }, [items, state, load, latitude, longitude]);
  function open(item: Search) {
    setSelected(item); setTip(""); setPhone(""); setTipError(""); setSent(false);
    onOpen(item.id);
  }
  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (!detailId) {
      if (element.open) element.close();
      return;
    }
    if (state !== "ready") return;
    const item = items.find(x => x.id === detailId && new Date(x.expiresAt).getTime() > Date.now());
    if (!item) { onClose(); return; }
    if (selected?.id !== detailId) {
      setSelected(item); setTip(""); setPhone(""); setTipError(""); setSent(false);
      return;
    }
    if (!element.open) element.showModal();
  }, [detailId, selected, state, items, onClose]);
  async function send() {
    if (!selected || busy || sent) return;
    setBusy(true); setTipError("");
    try {
      const response = await fetch("/api/buscados", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ action: "tip", id: selected.id, description: tip, phone }) });
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudo enviar.");
      setSent(true);
    } catch (e) { setTipError(e instanceof Error ? e.message : "No se pudo enviar."); }
    finally { setBusy(false); }
  }
  const visible = items.filter(x => new Date(x.expiresAt).getTime() > Date.now());
  return <section id="buscados" className="scroll-mt-24 mt-4 rounded-2xl border border-teal-500/35 bg-slate-900/75 p-3" aria-label="Buscados">
    <div className="flex items-center justify-between gap-2">
      <div><h2 className="text-lg font-black text-teal-100">🔎 Buscados</h2><p className="text-xs text-slate-400">{zone || "Mascotas y bienes de tu zona"}</p></div>
      <button type="button" disabled={state==="loading"} onClick={()=>void load(true)} className="min-h-10 rounded-xl border border-teal-700 bg-teal-950/50 px-3 text-xs font-bold text-teal-100 disabled:opacity-50">{state==="idle" ? "Ver mi zona" : "↻ Actualizar"}</button>
    </div>
    {state === "idle" && <p className="mt-2 text-xs text-slate-400">Consultá fotos aprobadas por el Centro de Monitoreo y colaborá con información.</p>}
    {state === "loading" && <p role="status" className="py-3 text-sm text-slate-400">Buscando en tu zona…</p>}
    {state === "error" && <p role="status" className="mt-2 text-xs text-amber-200">{error}</p>}
    {state === "ready" && !visible.length && <p className="mt-3 rounded-xl bg-slate-950 p-3 text-center text-sm text-slate-400">No hay búsquedas publicadas en tu zona.</p>}
    {state === "ready" && visible.length > 0 && <>
      <div className={all ? "mt-3 grid grid-cols-2 gap-2" : "mt-3 flex snap-x gap-2 overflow-x-auto pb-2"}>
        {(all ? visible : visible.slice(0, 8)).map(item => <button key={item.id} type="button" onClick={()=>open(item)} className={`min-w-0 overflow-hidden rounded-xl border border-slate-700 bg-slate-950 text-left ${all ? "" : "w-[46%] shrink-0 snap-start"}`}>
          <img src={"/api/buscados/foto/"+item.id} alt={item.title} loading="lazy" className="aspect-[4/3] w-full bg-black object-contain" />
          <div className="p-2"><p className="text-[10px] font-bold text-teal-300">{item.category}</p><p className="mt-1 line-clamp-2 break-words text-sm font-black text-white">{item.title}</p><p className="mt-1 truncate text-[11px] text-slate-400">{item.locality || item.district}</p><span className="mt-2 block font-bold text-xs text-teal-200">Ver y colaborar ›</span></div>
        </button>)}
      </div>
      {visible.length > 2 && <button type="button" onClick={()=>setAll(v=>!v)} className="mt-1 w-full rounded-lg border border-slate-700 p-2 text-xs font-bold text-teal-100">{all ? "Mostrar menos" : "Ver todos ("+visible.length+")"}</button>}
      <p className="mt-2 text-[11px] text-slate-400">Avisos revisados por el centro. No intervengas ni confrontes a nadie.</p>
    </>}
    <dialog ref={dialog} onCancel={e=>{e.preventDefault();onClose();}} className="m-auto max-h-[85dvh] w-[calc(100%-24px)] max-w-md overflow-y-auto rounded-2xl border border-teal-800 bg-slate-950 p-4 text-white backdrop:bg-black/80">
      {selected && <div className="space-y-3">
        <header className="flex items-center justify-between gap-2"><div><p className="text-xs text-teal-300">{selected.category}</p><h3 className="break-words text-lg font-black">{selected.title}</h3></div><button aria-label="Cerrar" type="button" onClick={onClose} className="h-10 w-10 shrink-0 rounded-xl bg-slate-800">✕</button></header>
        <img src={"/api/buscados/foto/"+selected.id} alt={selected.title} className="max-h-[35dvh] w-full rounded-xl bg-black object-contain"/>
        <p className="break-words text-sm">{selected.description}</p><p className="text-xs text-slate-400">{selected.locality || selected.district} · Aviso del {new Date(selected.publishedAt).toLocaleDateString("es-AR")}</p>
        <div className="rounded-xl border border-teal-800 bg-teal-950/30 p-3 space-y-2"><h4 className="font-black">¿Tenés información?</h4>
        {accountRequired ? <a href="/cuenta" className="block rounded-xl bg-sky-900 p-3 text-center font-bold">Ingresar con correo para colaborar</a> : sent ? <p role="status" className="text-sm text-teal-200">✓ Dato enviado al Centro de Monitoreo. ¡Gracias por colaborar!</p> : <>
          <p className="text-xs text-slate-300">Contá qué viste, dónde y cuándo. El centro revisará tu mensaje. No se publicará.</p>
          <label className="block text-xs">Información<textarea value={tip} onChange={e=>setTip(e.target.value)} maxLength={1000} rows={3} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-base"/></label>
          <label className="block text-xs">Teléfono de contacto (opcional y privado)<input type="tel" value={phone} onChange={e=>setPhone(e.target.value)} maxLength={40} className="mt-1 w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-base"/></label>
          {tipError && <p role="alert" className="text-xs text-red-300">{tipError}</p>}
          <button disabled={busy || tip.trim().length < 10} onClick={()=>void send()} className="min-h-11 w-full rounded-xl bg-teal-600 font-black disabled:opacity-50">{busy ? "Enviando…" : "Enviar dato al centro"}</button>
        </>}
        </div>
        <p className="text-xs text-slate-400">No es un canal de urgencias. Si hay peligro inmediato, llamá al 911.</p>
      </div>}
    </dialog>
  </section>;
}
