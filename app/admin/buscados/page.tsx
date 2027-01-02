"use client";
import { useCallback, useEffect, useRef, useState } from "react";
type Source = { id: number; sourceType: "pet" | "vehicle"; category: string; active: boolean; imageUrl: string | null; locality: string | null; district: string; center: { latitude: number; longitude: number } | null; centerLabel: string };
type Search = { id: string; title: string; description: string; category: string; active: boolean; expiresAt: string; locality: string | null; district: string; petReportId: number | null; trackingTargetId: number | null; notificationStatus: string; notificationSent: number; notificationFailed: number; _count: { tips: number } };
type Tip = { id: number; description: string; phone: string | null; reviewed: boolean; createdAt: string };
const field = "w-full rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm";
async function toJpeg(blob: Blob) {
  if (blob.size > 10*1024*1024 || !blob.type.startsWith("image/")) throw new Error("Elegí una imagen de hasta 10 MB.");
  const bitmap = await createImageBitmap(blob);
  try {
    const canvas = document.createElement("canvas");
    const scale = Math.min(1, 1000 / Math.max(bitmap.width, bitmap.height));
    canvas.width = Math.max(1, Math.round(bitmap.width*scale)); canvas.height = Math.max(1, Math.round(bitmap.height*scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("No se pudo preparar la imagen.");
    ctx.fillStyle = "#fff"; ctx.fillRect(0,0,canvas.width,canvas.height); ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
    const data = canvas.toDataURL("image/jpeg", .8);
    if (data.length > 800000) throw new Error("La foto es demasiado grande.");
    return data;
  } finally { bitmap.close(); }
}
export default function BuscadosAdmin() {
  const [source, setSource] = useState<Source | null>(null);
  const [items, setItems] = useState<Search[]>([]);
  const [selected, setSelected] = useState<Search | null>(null);
  const [tips, setTips] = useState<Tip[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("Vehículo buscado");
  const [photo, setPhoto] = useState("");
  const [approved, setApproved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [photoBusy, setPhotoBusy] = useState(false);
  const initialized = useRef(false);
  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/buscados"+window.location.search, {cache:"no-store"});
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudo actualizar.");
      setItems(data.items); setSource(data.source);
      if (!initialized.current && data.source) { setCategory(data.source.category); initialized.current = true; }
    } catch(e) { setError(e instanceof Error ? e.message : "Error de conexión."); }
    finally { setLoading(false); }
  }, []);
  const loadTips = useCallback(async(id:string) => {
    try {
      const response = await fetch("/api/admin/buscados?search="+encodeURIComponent(id), {cache:"no-store"});
      const data = await response.json();
      if (!response.ok || !data.success) throw new Error(data.error || "No se pudieron cargar los datos.");
      setSelected(data.search); setTips(data.tips);
    } catch(e) { setError(e instanceof Error ? e.message : "Error de conexión."); }
  }, []);
  useEffect(()=>{void load(); const timer=window.setInterval(()=>{ if(!document.hidden) void load(); },15000); return ()=>window.clearInterval(timer);},[load]);
  useEffect(()=>{if(!selected?.id)return; const id=selected.id; const timer=window.setInterval(()=>{if(!document.hidden)void loadTips(id);},15000); return ()=>window.clearInterval(timer);},[selected?.id,loadTips]);
  async function prepare(file?: File) {
    if(photoBusy)return;
    setPhotoBusy(true); setError(""); setApproved(false);
    try {
      const blob=file || await (async()=>{if(!source?.imageUrl)throw new Error("No hay foto de referencia."); const r=await fetch(source.imageUrl,{cache:"no-store"}); if(!r.ok)throw new Error("Descargá la foto y seleccionala manualmente."); return r.blob();})();
      setPhoto(await toJpeg(blob));
    } catch(e){setPhoto("");setError(e instanceof Error?e.message:"No se pudo preparar la foto.");}
    finally{setPhotoBusy(false);}
  }
  async function action(body:object) {
    if(busy)return;
    setBusy(true);setError("");setNotice("");
    try {
      const response=await fetch("/api/admin/buscados",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await response.json();
      if(!response.ok||!data.success)throw new Error(data.error||"No se pudo guardar.");
      setNotice("Operación guardada.");
      await load(); if(selected)await loadTips(selected.id);
      return true;
    } catch(e){setError(e instanceof Error?e.message:"No se pudo completar.");return false;}
    finally{setBusy(false);}
  }
  async function publish(){
    if(!source||!approved||!photo||busy||!source.center)return;
    if(!window.confirm("¿Aprobar la publicación pública? La primera aprobación enviará un aviso normal dentro de 5 km."))return;
    if(await action({action:"publish",type:source.sourceType,sourceId:source.id,category,title,description,photo:photo.split(",")[1],approved:true})){
      setApproved(false);setPhoto("");setTitle("");setDescription("");setNotice("Aviso publicado. El envío de notificaciones se procesa en segundo plano.");
    }
  }
  return <main className="min-h-screen bg-slate-950 p-3 text-white"><div className="mx-auto max-w-7xl space-y-3">
    <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-900 p-3"><div><h1 className="text-xl font-black">🔎 Buscados</h1><p className="text-xs text-slate-400">Publicaciones autorizadas · radio 5 km · aportes privados</p></div><div className="flex gap-2"><a href="/admin/mascotas" className="rounded-lg border border-slate-700 p-2 text-sm font-bold">Mascotas</a><a href="/admin/seguimientos" className="rounded-lg border border-slate-700 p-2 text-sm font-bold">Seguimientos</a><a href="/admin" className="rounded-lg border border-slate-700 p-2 text-sm font-bold">← Monitoreo</a></div></header>
    {error&&<p role="alert" className="rounded-lg bg-red-950 p-3 text-sm text-red-200">{error}</p>}{notice&&<p role="status" className="rounded-lg bg-teal-950 p-3 text-sm text-teal-200">{notice}</p>}
    <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      <section className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-3">
      <h2 className="font-black">Aprobar publicación</h2>
      {!source ? <p className="text-sm text-slate-400">Abrí un reporte de mascotas o un seguimiento de vehículo/bicicleta y elegí «Publicar en Buscados». Nunca se publica un seguimiento de personas.</p> : <>
        <p className="text-xs text-slate-400">Caso #{source.id} · {source.locality||source.district} · {source.centerLabel}</p>
        {!source.active||!source.center ? <p className="rounded-lg bg-amber-950 p-2 text-sm">El caso debe estar activo y tener una ubicación válida. En seguimientos de vehículos, indicá una localidad en el seguimiento.</p> : <>
        {source.sourceType==="vehicle"&&<label className="block text-xs">Tipo de bien<select className={field} value={category} onChange={e=>{setCategory(e.target.value);setApproved(false);}}><option>Vehículo buscado</option><option>Bicicleta buscada</option></select></label>}
        <label className="block text-xs">Título público<input className={field} value={title} maxLength={70} onChange={e=>{setTitle(e.target.value);setApproved(false);}} placeholder="Ej.: Bicicleta roja"/></label>
        <label className="block text-xs">Descripción pública<textarea className={field} value={description} maxLength={220} rows={2} onChange={e=>{setDescription(e.target.value);setApproved(false);}} placeholder="Rasgos del bien o mascota. No incluyas datos personales."/></label>
        <div className="flex flex-wrap gap-2">
          {source.imageUrl&&<button disabled={photoBusy} onClick={()=>void prepare()} className="rounded-lg border border-teal-700 bg-teal-950 p-2 text-xs font-bold">Usar foto del caso</button>}
          <label className="cursor-pointer rounded-lg border border-slate-700 p-2 text-xs font-bold">Elegir otra imagen<input type="file" accept="image/*" className="sr-only" onChange={e=>{const file=e.target.files?.[0];if(file)void prepare(file);}} disabled={photoBusy}/></label>
        </div>
        {photoBusy&&<p className="text-xs text-slate-400">Preparando imagen…</p>}
        {photo&&<img src={photo} alt="Vista previa exacta de la publicación" className="max-h-48 w-full rounded-lg bg-black object-contain"/>}
        <label className="flex items-start gap-2 rounded-lg border border-amber-700 bg-amber-950/25 p-3 text-xs"><input type="checkbox" checked={approved} onChange={e=>setApproved(e.target.checked)} className="mt-1"/><span>Verifiqué la búsqueda y la autorización del responsable para publicar. La foto muestra únicamente la mascota o el bien perdido/robado, sin personas, patentes, direcciones ni otros datos privados. No es un aviso por mera sospecha.</span></label>
        <button disabled={busy||!approved||!photo||title.trim().length<3||description.trim().length<5} onClick={()=>void publish()} className="min-h-11 w-full rounded-lg bg-teal-700 font-black disabled:opacity-40">Aprobar y publicar · 14 días</button><p className="text-xs text-slate-400">Primera aprobación: notificación a dispositivos habilitados dentro de 5 km. Renovar no repite el aviso.</p>
        </>}
      </>}
      </section>
      <section className="rounded-xl border border-slate-800 bg-slate-900 p-3 space-y-2"><div className="flex justify-between"><h2 className="font-black">Publicaciones y aportes</h2><button onClick={()=>void load()} className="text-xs text-teal-200">↻ Actualizar</button></div>
      {loading&&<p className="text-sm text-slate-400">Cargando…</p>}
      {!loading&&!items.length&&<p className="p-3 text-sm text-slate-400">Todavía no hay publicaciones.</p>}
      {items.map(item=>{const live=item.active&&new Date(item.expiresAt)>new Date();return <article key={item.id} className="flex flex-wrap items-center gap-2 rounded-lg border border-slate-700 bg-slate-950 p-3">
        {live&&<img src={"/api/buscados/foto/"+item.id} alt="" className="h-14 w-16 rounded-lg bg-black object-contain"/>}
        <div className="min-w-0 flex-1"><p className="font-bold break-words">{item.title}</p><p className="text-xs text-slate-400">{item.category} · {item.locality||item.district} · {live?"Publicado":"Retirado/vencido"}</p><p className="text-[11px] text-slate-400">Aviso: {item.notificationStatus==="complete"?"procesado":item.notificationStatus==="partial"?"incompleto":item.notificationStatus==="sending"?"enviando":"pendiente"} · {item.notificationSent} aceptados · {item.notificationFailed} fallidos</p></div>
        <button onClick={()=>void loadTips(item.id)} className="rounded-lg bg-teal-950 px-2 py-2 text-xs font-bold text-teal-200">Aportes ({item._count.tips})</button>
        <a href={"/admin/buscados?type="+(item.petReportId?"pet&id="+item.petReportId:"vehicle&id="+item.trackingTargetId)} className="rounded-lg border border-slate-700 p-2 text-xs">Revisar / renovar</a>
        {live&&<button disabled={busy} onClick={()=>{if(window.confirm("¿Retirar el aviso de la app?"))void action({action:"withdraw",id:item.id});}} className="rounded-lg border border-red-800 px-2 py-2 text-xs text-red-200">Retirar</button>}
      </article>})}
      {selected&&<div className="space-y-2 rounded-xl border border-teal-700 p-3"><div className="flex justify-between"><h3 className="font-bold">Aportes · {selected.title}</h3><button onClick={()=>{setSelected(null);setTips([]);}}>✕</button></div>{!tips.length&&<p className="text-xs text-slate-400">No hay aportes.</p>}
        {tips.map(t=><article key={t.id} className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-400">{new Date(t.createdAt).toLocaleString("es-AR")} · {t.reviewed?"Revisado":"Nuevo"}</p><p className="my-2 whitespace-pre-wrap break-words text-sm">{t.description}</p>{t.phone&&<a className="text-sm text-teal-200" href={"tel:"+t.phone}>☎ {t.phone}</a>}{!t.reviewed&&<button disabled={busy} onClick={()=>void action({action:"review",id:selected.id,tipId:t.id})} className="ml-2 rounded-lg border border-slate-700 p-2 text-xs">Marcar revisado</button>}</article>)}
      </div>}
      </section>
    </div>
  </div></main>;
}
