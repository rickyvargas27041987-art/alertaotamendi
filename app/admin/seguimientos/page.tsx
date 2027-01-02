"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import TrackingPhotoInput from "@/app/components/TrackingPhotoInput";
import { matchesTrackingSearch, validateTrackingPhoto } from "@/lib/trackingForm.mjs";
import { canonicalJurisdiction } from "@/lib/reportJurisdiction.mjs";
import type { LocalidadArgentina } from "@/app/data/localidadesArgentina";

type Zone = { province: string; district: string; locality: string | null };
type CurrentUser = { role: string; name: string; organizationType?: string; zones: Zone[] };
type TrackingTarget = {
  id: number; type: "PERSON" | "VEHICLE"; title: string; reason: string;
  description: string | null; imageUrl: string | null; province: string | null;
  district: string | null; locality: string | null; active: boolean; createdByName: string;
  personAge: string | null; personFeatures: string | null; vehiclePlate: string | null;
  vehicleMake: string | null; vehicleModel: string | null; vehicleColor: string | null;
  vehicleType: string | null; distinctive: string | null; closedAt: string | null;
  createdAt: string; updatedAt: string;
};

const emptyForm = {
  type: "PERSON" as "PERSON" | "VEHICLE", title: "", reason: "", description: "",
  province: "", district: "", locality: "", personAge: "", personFeatures: "",
  vehiclePlate: "", vehicleMake: "", vehicleModel: "", vehicleColor: "", vehicleType: "", distinctive: "",
};

async function uploadPhoto(file: File) {
  const authorization = await fetch("/api/media/upload-url", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ folder: "fotos", fileName: file.name, contentType: file.type, size: file.size }),
  });
  const permission = await authorization.json().catch(() => null);
  if (!authorization.ok || !permission?.success) throw new Error(permission?.error || "No se pudo autorizar la foto.");
  const { error } = await supabase.storage.from("alertas").uploadToSignedUrl(permission.path, permission.token, file, { contentType: file.type || undefined });
  if (error) throw error;
  return String(permission.publicUrl);
}

export default function SeguimientosPage() {
  const router = useRouter();
  const [currentUser, setCurrentUser] = useState<CurrentUser | null>(null);
  const [targets, setTargets] = useState<TrackingTarget[]>([]);
  const [tab, setTab] = useState<"PERSON" | "VEHICLE">("PERSON");
  const [showFinished, setShowFinished] = useState(false);
  const [search, setSearch] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [photo, setPhoto] = useState<File | null>(null);
  const [photoError, setPhotoError] = useState("");
  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);
  const [sortBy, setSortBy] = useState<"recent" | "oldest">("recent");
  const [localities, setLocalities] = useState<LocalidadArgentina[]>([]);
  const [catalogError, setCatalogError] = useState(false);
  const [catalogRetry, setCatalogRetry] = useState(0);
  const savedDrafts = useRef<Partial<Record<"PERSON" | "VEHICLE", { form: typeof emptyForm; photo: File | null; photoError: string }>>>({});
  const savedUploads = useRef(new WeakMap<File, string>());
  const savingRef = useRef(false);
  const loadRef = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  async function load() {
    if (loadRef.current) return;
    loadRef.current = true;
    setLoading(true);
    setError("");
    try {
      const meResponse = await fetch("/api/admin/me", { cache: "no-store" });
      const me = await meResponse.json();
      if (meResponse.status === 401) { router.push("/admin/login"); return; }
      if (!meResponse.ok || !me.success) { setError("No se pudo verificar la sesión. Reintentá con Actualizar."); return; }
      if (me.user?.role === "INSTITUTIONAL") { router.push("/admin"); return; }
      setCurrentUser(me.user);
      const firstZone = Array.isArray(me.user?.zones) ? me.user.zones[0] : null;
      if (firstZone) setForm(current => !current.province && !current.district ? { ...current, province: firstZone.province, district: firstZone.district, locality: firstZone.locality || "" } : current);
      const response = await fetch("/api/admin/tracking-targets", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.success) { setError(data.error || "No se pudieron cargar los seguimientos."); return; }
      setTargets(Array.isArray(data.targets) ? data.targets : []);
    } catch { setError("No se pudo conectar con el Centro de Monitoreo."); }
    finally { setLoading(false); loadRef.current = false; }
  }

  useEffect(() => { void load(); }, []);
  useEffect(() => {
    let active = true;
    setCatalogError(false);
    import("@/app/data/localidadesArgentina").then(data => { if (active) setLocalities(data.localidadesArgentina); }).catch(() => { if (active) setCatalogError(true); });
    return () => { active = false; };
  }, [catalogRetry]);

  const receivePhoto = useCallback((files: File[]) => {
    if (savingRef.current) return;
    const result = validateTrackingPhoto(files);
    setPhotoError(result.error);
    if (result.file) setPhoto(result.file);
  }, []);

  useEffect(() => {
    function handlePaste(event: ClipboardEvent) {
      if (saving || preview || !currentUser || currentUser.role === "INSTITUTIONAL") return;
      // Captura una imagen copiada incluso al entrar en la página; no interfiere
      // al pegar texto en los campos ni en el buscador de la lista.
      const target = event.target;
      if (target instanceof Element && !formRef.current?.contains(target) && target.closest("input, textarea, select, [contenteditable=true]")) return;
      const data = event.clipboardData;
      if (!data) return;
      const files = Array.from(data.files);
      const clipboardFiles = files.length ? files : Array.from(data.items).filter(item => item.kind === "file").map(item => item.getAsFile()).filter((file): file is File => file !== null);
      if (!clipboardFiles.length) return;
      event.preventDefault();
      receivePhoto(clipboardFiles);
    }
    window.addEventListener("paste", handlePaste);
    return () => window.removeEventListener("paste", handlePaste);
  }, [currentUser, preview, receivePhoto, saving]);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (preview && dialog && !dialog.open) dialog.showModal();
    if (!preview && dialog?.open) dialog.close();
  }, [preview]);

  const visibleTargets = useMemo(() => {
    return targets.filter(t =>
      t.type === tab && (showFinished ? !t.active : t.active) &&
      matchesTrackingSearch(search, [String(t.id), t.title, t.reason, t.description, t.vehiclePlate, t.vehicleMake, t.vehicleModel, t.vehicleColor, t.vehicleType, t.locality, t.district, t.province, t.personFeatures, t.distinctive], t.vehiclePlate)
    ).sort((a, b) => sortBy === "recent" ? Date.parse(b.updatedAt) - Date.parse(a.updatedAt) : Date.parse(a.updatedAt) - Date.parse(b.updatedAt));
  }, [targets, tab, showFinished, search, sortBy]);
  const activePeople = targets.filter(t => t.type === "PERSON" && t.active).length;
  const activeVehicles = targets.filter(t => t.type === "VEHICLE" && t.active).length;
  const currentTypeTargets = targets.filter(t => t.type === tab);
  const activeCount = currentTypeTargets.filter(t => t.active).length;
  const zones = currentUser?.zones ?? [];
  const restrictedZone = currentUser?.role !== "ADMIN";
  const zoneIndex = zones.findIndex(z => z.province === form.province && z.district === form.district && (z.locality || "") === form.locality);
  const allowedZone = zoneIndex >= 0 ? zones[zoneIndex] : zones.find(z => z.province === form.province && z.district === form.district && !z.locality);
  const provinceOptions = useMemo(() => [...new Set(localities.map(l => l.provincia))].sort((a,b) => a.localeCompare(b,"es")), [localities]);
  const districtOptions = useMemo(() => [...new Set(localities.filter(l => l.provincia === form.province).map(l => l.municipio || l.departamento || "").filter(Boolean))].sort((a,b) => a.localeCompare(b,"es")), [localities, form.province]);
  const localityOptions = useMemo(() => [...new Set(localities.filter(l => l.provincia === form.province && (l.municipio || l.departamento) === form.district).map(l => l.nombre))].sort((a,b) => a.localeCompare(b,"es")), [localities, form.province, form.district]);

  const confirmedZone = useMemo(() => canonicalJurisdiction(form, localities), [form.province,form.district,form.locality,localities]);
  const validSelection = Boolean(confirmedZone && (!form.locality || confirmedZone.locality));

  function switchType(type: "PERSON" | "VEHICLE") {
    if (type === tab || savingRef.current) return;
    savedDrafts.current[tab] = { form, photo, photoError };
    const draft = savedDrafts.current[type];
    setTab(type);
    setForm(draft?.form ?? { ...emptyForm, type, province: form.province, district: form.district, locality: form.locality });
    setPhoto(draft?.photo ?? null);
    setPhotoError(draft?.photoError ?? ""); setError(""); setMessage(""); setSearch("");
  }

  function selectZone(index: number) {
    const zone = zones[index];
    if (zone) setForm(current => ({ ...current, province: zone.province, district: zone.district, locality: zone.locality || "" }));
  }

  async function createTarget(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (savingRef.current || !currentUser || currentUser.role === "INSTITUTIONAL") return;
    setError(""); setMessage("");
    const title = form.title.trim() || (tab === "VEHICLE" ? form.vehiclePlate.trim().toUpperCase() : "");
    if (title.length < 2) { setError(tab === "PERSON" ? "Ingresá un nombre o una referencia." : "Ingresá una patente o referencia."); return; }
    if (form.reason.trim().length < 2) { setError("Indicá brevemente el motivo del seguimiento."); return; }
    if (!validSelection) { setError("Seleccioná una provincia, partido y, si corresponde, una localidad del catálogo."); return; }
    if (restrictedZone && !allowedZone) { setError("Seleccioná una jurisdicción asignada a tu cuenta."); return; }
    if (photoError) return;
    if (photo) {
      const result = validateTrackingPhoto([photo]);
      if (result.error) { setPhotoError(result.error); return; }
    }
    savingRef.current = true;
    setSaving(true);
    try {
      let imageUrl = photo ? savedUploads.current.get(photo) ?? null : null;
      if (photo && !imageUrl) {
        imageUrl = await uploadPhoto(photo);
        savedUploads.current.set(photo, imageUrl);
      }
      const response = await fetch("/api/admin/tracking-targets", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...form, type: tab, title, imageUrl }) });
      const data = await response.json();
      if (!response.ok || !data.success) { setError(data.error || "No se pudo crear el seguimiento."); return; }
      setForm({ ...emptyForm, type: tab, province: form.province, district: form.district, locality: form.locality });
      delete savedDrafts.current[tab];
      setPhoto(null); setPhotoError(""); setShowFinished(false); setSearch("");
      if (data.target) setTargets(previous => [data.target, ...previous.filter(t => t.id !== data.target.id)]);
      setMessage("✅ Seguimiento creado."); await load();
    } catch (cause) { console.error(cause); setError(cause instanceof Error ? cause.message : "No se pudo guardar el seguimiento. Probá nuevamente."); }
    finally { setSaving(false); savingRef.current = false; }
  }

  async function changeActive(target: TrackingTarget, active: boolean) {
    if (!window.confirm(`${active ? "¿Reactivar" : "¿Finalizar"} el seguimiento #${target.id}: ${target.title}?`)) return;
    setBusyId(target.id); setError(""); setMessage("");
    try {
      const response = await fetch("/api/admin/tracking-targets", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: target.id, active }) });
      const data = await response.json();
      if (!response.ok || !data.success) { setError(data.error || "No se pudo actualizar."); return; }
      if (data.target) setTargets(previous => previous.map(t => t.id === data.target.id ? data.target : t));
      setMessage(active ? "✅ Seguimiento reactivado." : "✅ Seguimiento finalizado."); await load();
    } catch { setError("No se pudo actualizar el seguimiento."); }
    finally { setBusyId(null); }
  }


  return <main className="min-h-screen bg-slate-950 text-white"><div className="ops-page mx-auto max-w-[1920px]">
    <header className="ops-heading rounded-2xl border border-slate-800 bg-slate-900/80">
      <div><p className="text-[10px] font-black uppercase tracking-wider text-cyan-400">Centro de Monitoreo</p><h1 className="text-xl font-black">🎯 Seguimientos</h1></div>
      <div className="flex flex-wrap gap-2"><button type="button" onClick={() => router.push("/admin/coincidencias")} className="ops-button rounded-xl border border-amber-700 bg-amber-950/30 text-amber-200 font-bold">⚠ Coincidencias</button><button type="button" onClick={() => router.push("/admin")} className="ops-button rounded-xl border border-slate-700 bg-slate-950 font-bold hover:bg-slate-800">← Monitoreo</button></div>
    </header>

    <section className="ops-toolbar" aria-label="Tipo y estado del seguimiento">
      <button type="button" aria-pressed={tab === "PERSON"} disabled={saving} onClick={() => switchType("PERSON")} className={`ops-choice ${tab === "PERSON" ? "border-orange-500/60 bg-orange-950/30 text-orange-200" : "border-slate-800 bg-slate-900"}`}>👤 Personas <strong>{activePeople}</strong> <span>activas</span></button>
      <button type="button" aria-pressed={tab === "VEHICLE"} disabled={saving} onClick={() => switchType("VEHICLE")} className={`ops-choice ${tab === "VEHICLE" ? "border-cyan-500/60 bg-cyan-950/30 text-cyan-200" : "border-slate-800 bg-slate-900"}`}>🚗 Vehículos <strong>{activeVehicles}</strong> <span>activos</span></button>
      <button type="button" onClick={() => void load()} disabled={loading} className="ops-button ml-auto rounded-lg border border-slate-700 bg-slate-900 font-bold disabled:opacity-50">↻ Actualizar</button>
    </section>

    {(error || message) && <div role={error ? "alert" : "status"} className={`ops-notice rounded-xl border text-sm font-semibold ${error ? "border-red-800 bg-red-950/40 text-red-200" : "border-emerald-800 bg-emerald-950/30 text-emerald-200"}`}>{error || message}</div>}

    <div className="ops-workspace ops-tracking">
      <form ref={formRef} onSubmit={createTarget} className="ops-pane ops-compact rounded-2xl border border-slate-800 bg-slate-900">
        <h2 className="ops-pane-title font-black">Nuevo seguimiento · {tab === "PERSON" ? "Persona" : "Vehículo"}</h2>
        <fieldset disabled={saving || !currentUser} className="ops-scroll ops-form-fields min-w-0 border-0 p-0">
        <TrackingPhotoInput file={photo} error={photoError} disabled={saving || !currentUser} onFiles={receivePhoto} onRemove={() => { setPhoto(null); setPhotoError(""); }} onClearError={() => setPhotoError("")} onPreview={url => setPreview({ url, title: "Foto de referencia · borrador" })} />
        <label className="mt-5 block text-sm font-semibold text-slate-300">{tab === "PERSON" ? "Nombre o referencia" : "Patente o referencia"}<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={tab === "PERSON" ? "Ej: Juan Pérez / persona perdida" : "Ej: Ford gris (o cargá la patente abajo)"} className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 outline-none focus:border-cyan-500" required={tab === "PERSON" || !form.vehiclePlate.trim()} /></label>
        <label className="mt-4 block text-sm font-semibold text-slate-300">Motivo<input value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} list="tracking-reasons" placeholder="Elegí o escribí el motivo" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3 outline-none focus:border-cyan-500" required /></label>
        <datalist id="tracking-reasons">{(tab === "PERSON" ? ["Búsqueda de paradero", "Solicitud de autoridad competente"] : ["Vehículo denunciado", "Solicitud de autoridad competente"]).map(reason => <option key={reason} value={reason} />)}</datalist>
        {tab === "PERSON" ? <><label className="mt-4 block text-sm text-slate-300">Edad aproximada <span className="text-slate-600">(opcional)</span><input value={form.personAge} onChange={(e) => setForm({ ...form, personAge: e.target.value })} placeholder="Ej: 35 años" className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" /></label><label className="mt-4 block text-sm text-slate-300">Rasgos importantes <span className="text-slate-600">(opcional)</span><input value={form.personFeatures} onChange={(e) => setForm({ ...form, personFeatures: e.target.value })} placeholder="Ropa, altura, tatuajes, etc." className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" /></label></> : <div className="ops-wide grid grid-cols-2 gap-2">{[["vehiclePlate","Patente"],["vehicleType","Tipo"],["vehicleMake","Marca"],["vehicleModel","Modelo"],["vehicleColor","Color"],["distinctive","Rasgo distintivo"]].map(([key,label]) => <label key={key} className="text-sm text-slate-300">{label}<input value={(form as Record<string,string>)[key]} onChange={(e) => setForm({ ...form, [key]: e.target.value })} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 p-2.5" /></label>)}</div>}
        <label className="ops-wide block text-sm text-slate-300">Descripción breve <span className="text-slate-600">(opcional)</span><textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} rows={2} placeholder="Información que ayude al operador a reconocerlo." className="mt-2 w-full rounded-xl border border-slate-700 bg-slate-950 p-3" /></label>
        <div className="ops-wide min-w-0 rounded-xl border border-slate-800 bg-slate-950/50 p-2">
          <p className="mb-1 text-xs font-bold text-slate-300">📍 Jurisdicción</p>
          {restrictedZone ? zones.length ? <>
            <select aria-label="Jurisdicción asignada" value={zoneIndex >= 0 ? zoneIndex : zones.indexOf(allowedZone!)} onChange={e => selectZone(Number(e.target.value))} className="w-full border border-slate-700 bg-slate-950 text-slate-200">
              <option value={-1} disabled>Seleccioná una jurisdicción</option>
              {zones.map((zone, i) => <option key={i} value={i}>{zone.locality ? `${zone.locality} · ` : ""}{zone.district} · {zone.province}</option>)}
            </select>
            {allowedZone && !allowedZone.locality && <select aria-label="Localidad opcional" value={form.locality} disabled={!localities.length} onChange={e => setForm({ ...form, locality: e.target.value })} className="mt-1 w-full border border-slate-700 bg-slate-950"><option value="">Todo el partido / departamento</option>{localityOptions.map(value => <option key={value} value={value}>{value}</option>)}</select>}
          </> : <p className="text-xs text-amber-300">Tu cuenta no tiene jurisdicciones asignadas.</p> : <div className="ops-jurisdiction">
            <select aria-label="Provincia" value={form.province} disabled={!localities.length} onChange={e => setForm(current => ({ ...current, province: e.target.value, district: "", locality: "" }))} className="border border-slate-700 bg-slate-950" required>
              <option value="">{localities.length ? "Provincia" : "Cargando…"}</option>{provinceOptions.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
            <select aria-label="Partido o departamento" value={form.district} disabled={!form.province || !districtOptions.length} onChange={e => setForm(current => ({ ...current, district: e.target.value, locality: "" }))} className="border border-slate-700 bg-slate-950" required>
              <option value="">Partido / departamento</option>{districtOptions.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
            <select aria-label="Localidad" value={form.locality} disabled={!form.district || !localityOptions.length} onChange={e => setForm(current => ({ ...current, locality: e.target.value }))} className="border border-slate-700 bg-slate-950">
              <option value="">Localidad (opcional)</option>{localityOptions.map(value => <option key={value} value={value}>{value}</option>)}
            </select>
          </div>}
          {catalogError && <p role="status" className="mt-2 text-xs text-amber-200">No se pudo cargar el catálogo de jurisdicciones. <button type="button" onClick={() => setCatalogRetry(value => value + 1)} className="underline">Reintentar</button></p>}
          {!catalogError && localities.length > 0 && form.province && form.district && !validSelection && <p role="status" className="mt-2 text-xs text-amber-200">La jurisdicción no coincide con el catálogo. Seleccioná una opción válida.</p>}
        </div>
        </fieldset>
        <button type="submit" disabled={saving || !currentUser || !validSelection || Boolean(photoError) || (restrictedZone && !allowedZone)} className="ops-submit rounded-xl bg-cyan-600 font-black hover:bg-cyan-500 disabled:opacity-50">{saving ? "Guardando…" : "🎯 Crear seguimiento"}</button>
      </form>

      <section className="ops-pane ops-compact rounded-2xl border border-slate-800 bg-slate-900/70">
        <div className="ops-pane-title flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-black">{showFinished ? "Seguimientos finalizados" : "Seguimientos activos"} <span className="text-xs text-slate-400">({visibleTargets.length})</span></h2>
          <div className="flex gap-1"><button type="button" aria-pressed={!showFinished} onClick={() => setShowFinished(false)} className="ops-tab rounded-lg border px-2 py-1 text-xs font-bold">Activos ({activeCount})</button><button type="button" aria-pressed={showFinished} onClick={() => setShowFinished(true)} className="ops-tab rounded-lg border px-2 py-1 text-xs font-bold">Finalizados ({currentTypeTargets.length - activeCount})</button></div>
        </div>
        <div className="flex flex-wrap gap-2">
          <input aria-label="Buscar seguimientos" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar por nombre, patente, localidad o Nº..." className="ops-search min-w-[160px] flex-1 rounded-lg border border-slate-700 bg-slate-950 text-sm outline-none focus:border-cyan-500" />
          <select aria-label="Orden de seguimientos" value={sortBy} onChange={e => setSortBy(e.target.value === "oldest" ? "oldest" : "recent")} className="rounded-lg border border-slate-700 bg-slate-950 px-2 text-xs"><option value="recent">Última actividad</option><option value="oldest">Actividad más antigua</option></select>
        </div>
        <div className="ops-scroll">
        {loading ? <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-8 text-center text-slate-500">Cargando…</div> : visibleTargets.length === 0 ? <div className="mt-5 rounded-2xl border border-slate-800 bg-slate-950 p-8 text-center text-slate-500">{search.trim() ? "No hay seguimientos que coincidan con la búsqueda." : "No hay seguimientos en esta sección."}</div> : <div className="ops-tracking-cards grid gap-2">{visibleTargets.map((target) => <article key={target.id} className="rounded-2xl border border-slate-800 bg-slate-950 p-4"><div className="flex gap-3">{target.imageUrl ? <button type="button" className="tracking-card-thumb h-20 w-20 shrink-0 rounded-xl border border-slate-700 bg-black" onClick={() => setPreview({ url: target.imageUrl!, title: target.title })} aria-label={`Ampliar fotografía de ${target.title}`}><img src={target.imageUrl} alt="Foto de referencia" className="h-full w-full rounded-xl object-contain" loading="lazy" /></button> : <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-2xl border border-slate-800 bg-slate-900 text-3xl">{target.type === "PERSON" ? "👤" : "🚗"}</div>}<div className="min-w-0 flex-1"><div className="flex items-start justify-between gap-2"><h3 className="break-words font-black">{target.title} <span className="text-[11px] font-medium text-slate-400">#{target.id}</span></h3><span className={`shrink-0 rounded-full px-2 py-1 text-[10px] font-black ${target.active ? "bg-emerald-500/15 text-emerald-300" : "bg-slate-800 text-slate-400"}`}>{target.active ? "ACTIVO" : "FINALIZADO"}</span></div><p className="mt-1 text-xs font-semibold text-amber-300">{target.reason}</p><p className="mt-2 text-xs text-slate-500">📍 {target.locality ? `${target.locality} · ` : ""}{target.district || "Sin partido"} · {target.province || "Sin provincia"}</p></div></div>{target.type === "PERSON" ? <div className="mt-3 space-y-1 text-xs text-slate-400">{target.personAge && <p><span className="text-slate-600">Edad:</span> {target.personAge}</p>}{target.personFeatures && <p><span className="text-slate-600">Rasgos:</span> {target.personFeatures}</p>}</div> : <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-slate-400">{target.vehiclePlate && <p><span className="text-slate-600">Patente:</span> {target.vehiclePlate}</p>}{target.vehicleType && <p><span className="text-slate-600">Tipo:</span> {target.vehicleType}</p>}{target.vehicleMake && <p><span className="text-slate-600">Marca:</span> {target.vehicleMake}</p>}{target.vehicleModel && <p><span className="text-slate-600">Modelo:</span> {target.vehicleModel}</p>}{target.vehicleColor && <p><span className="text-slate-600">Color:</span> {target.vehicleColor}</p>}{target.distinctive && <p className="col-span-2"><span className="text-slate-600">Rasgo:</span> {target.distinctive}</p>}</div>}{target.description && <p className="mt-3 rounded-xl bg-slate-900 p-3 text-xs leading-5 text-slate-300">{target.description}</p>}{target.active && target.type === "VEHICLE" && <a href={`/admin/buscados?type=vehicle&id=${target.id}`} className="mt-3 block rounded-lg border border-teal-700 p-2 text-center text-xs font-bold text-teal-200">🔎 Publicar en Buscados</a>}<div className="mt-3 flex items-center justify-between gap-2 border-t border-slate-800 pt-3"><div className="text-[11px] text-slate-400"><p>Alta: {new Date(target.createdAt).toLocaleString("es-AR")}</p><p>Por {target.createdByName}{target.closedAt ? ` · Finalizado: ${new Date(target.closedAt).toLocaleString("es-AR")}` : ""}</p></div><button type="button" disabled={busyId !== null} onClick={() => void changeActive(target, !target.active)} className={`rounded-xl px-3 py-2 text-xs font-black disabled:opacity-50 ${target.active ? "border border-red-800 bg-red-950/30 text-red-300" : "border border-emerald-800 bg-emerald-950/30 text-emerald-300"}`}>{target.active ? "Finalizar" : "Reactivar"}</button></div></article>)}</div>}
        </div>
      </section>
    </div>
    <dialog ref={dialogRef} onClose={() => setPreview(null)} aria-labelledby="tracking-preview-title" className="tracking-preview-dialog rounded-2xl border border-slate-600 bg-slate-950 text-white">
      {preview && <><header className="flex items-center justify-between gap-2 border-b border-slate-800 p-3"><h2 id="tracking-preview-title" className="min-w-0 truncate text-sm font-bold">{preview.title}</h2><button type="button" autoFocus onClick={() => dialogRef.current?.close()} className="rounded-lg border border-slate-600 px-3 py-2 text-xs font-bold">Cerrar (Esc)</button></header><img src={preview.url} alt="Foto de referencia ampliada" className="tracking-preview-image" /></>}
    </dialog>
  </div></main>;
}
