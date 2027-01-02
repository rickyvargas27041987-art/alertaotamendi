"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import CustomPrices from "@/app/components/CustomPrices";
import { coversZones, zoneKey, type CenterZone as Zone } from "@/lib/centerZones.mjs";
import { centerHasAccess, type CenterLicense } from "@/lib/centerLicense";
import { priceLabel } from "@/lib/customPricing";

type User = { id: number; name: string; username: string; role: string; active?: boolean; zones: Zone[] };
type Event = { id: number; action: string; amountCents: number | null; reference: string | null; details: string | null; createdAt: string };
type Center = CenterLicense & {
  billingEmail: string | null; monthlyCents: number | null; annualCents: number | null; updatedAt: string;
  users: User[]; events: Event[]; mpPreapprovalId: string | null; mpStatus: string | null;
  checkoutState: string | null; checkoutUrl: string | null; checkoutPlan: string | null;
  checkoutCents: number | null; mpLastPaymentAt: string | null;
};
type Province = { id: string; nombre: string };
const control = "rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm text-slate-100";
const button = "rounded-lg border border-slate-600 bg-slate-800 px-3 py-2 text-sm font-bold disabled:opacity-40";
const primary = "rounded-lg bg-cyan-700 px-3 py-2 text-sm font-bold disabled:opacity-40";
const labels: Record<string,string> = {COURTESY:"Cortesía",TRIAL:"Prueba",MONTHLY:"Mensual",ANNUAL:"Anual"};
const eventLabels: Record<string,string> = {CENTER_CREATED:"Centro creado",settings:"Datos actualizados",prices:"Precios actualizados",zones:"Jurisdicciones modificadas",link:"Usuario vinculado",unlink:"Usuario desvinculado",enable:"Centro habilitado",disable:"Centro suspendido",COURTESY:"Cortesía otorgada",TRIAL:"Prueba otorgada",MONTHLY:"Vigencia mensual manual",ANNUAL:"Vigencia anual manual","manual-payment":"Pago registrado manualmente",CHECKOUT_CREATED:"Enlace generado",MP_PAYMENT_ACCREDITED:"Mercado Pago: acreditado",MP_PAYMENT_REVIEW:"Mercado Pago: requiere revisión",MP_CONTRACT_CHECKED:"Contrato verificado",MP_CONTRACT_RELEASED:"Contrato cancelado desvinculado"};
const dateLabel = (date: string | Date | null) => date ? new Date(date).toLocaleDateString("es-AR", {timeZone: "America/Argentina/Buenos_Aires"}) : "—";
const zoneLabel = (z: Zone) => `${z.locality || "Partido completo"} · ${z.district} · ${z.province}`;
function status(center: Center) {
  if (!center.active) return "Suspendido";
  if (centerHasAccess(center)) return "Habilitado";
  if (center.subscriptionStatus === "PENDING") return "Pendiente de habilitación";
  return "Vencido / sin acceso";
}

function ZoneEditor({ value, onChange, provinces }: { value: Zone[]; onChange: (zones: Zone[]) => void; provinces: Province[] }) {
  const [province,setProvince] = useState("");
  const [district,setDistrict] = useState("");
  const [locality,setLocality] = useState("");
  const [districts,setDistricts] = useState<string[]>([]);
  const [localities,setLocalities] = useState<{id:string;name:string}[]>([]);
  const [error,setError] = useState("");
  useEffect(() => {
    if (!province) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(province)}`, {cache:"no-store",signal:controller.signal})
      .then(r=>r.json()).then(d=>{if(!controller.signal.aborted && d.success) setDistricts(d.districts || []);})
      .catch(()=>{if(!controller.signal.aborted) setError("No se pudieron cargar partidos.");});
    return ()=>controller.abort();
  },[province]);
  useEffect(() => {
    if (!district || !province) return;
    const controller = new AbortController();
    fetch(`/api/admin/jurisdictions?provinceId=${encodeURIComponent(province)}&district=${encodeURIComponent(district)}`,{cache:"no-store",signal:controller.signal})
      .then(r=>r.json()).then(d=>{if(!controller.signal.aborted && d.success) setLocalities(d.localities || []);})
      .catch(()=>{if(!controller.signal.aborted) setError("No se pudieron cargar localidades.");});
    return ()=>controller.abort();
  },[province,district]);
  function add() {
    const p = provinces.find(p=>p.id===province);
    if (!p || !districts.includes(district) || (locality && !localities.some(l=>l.name===locality))) return setError("Elegí una jurisdicción válida.");
    const z = {province:p.nombre,district,locality:locality||null};
    if (value.some(v=>zoneKey(v)===zoneKey(z))) return setError("La zona ya está incluida.");
    onChange([...value,z]); setError(""); setLocality("");
  }
  return <div className="space-y-2">
    {value.map((zone,i)=><div key={zoneKey(zone)} className="flex justify-between gap-2 rounded-lg border border-slate-700 p-2 text-xs"><span>{zoneLabel(zone)}</span><button type="button" onClick={()=>onChange(value.filter((_,j)=>j!==i))} className="font-bold text-red-300">Quitar</button></div>)}
    {value.length===0 && <p className="text-xs text-amber-200">Agregá al menos una zona.</p>}
    <div className="grid gap-2 sm:grid-cols-3">
      <select aria-label="Provincia" className={control} value={province} onChange={e=>{setProvince(e.target.value);setDistrict("");setLocality("");setDistricts([]);setLocalities([]);}}><option value="">Provincia</option>{provinces.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
      <select aria-label="Partido o departamento" className={control} disabled={!province} value={district} onChange={e=>{setDistrict(e.target.value);setLocality("");setLocalities([]);}}><option value="">Partido / departamento</option>{districts.map(d=><option key={d}>{d}</option>)}</select>
      <select aria-label="Localidad, opcional" className={control} disabled={!district} value={locality} onChange={e=>setLocality(e.target.value)}><option value="">Partido completo</option>{localities.map(l=><option key={l.id} value={l.name}>{l.name}</option>)}</select>
    </div>
    <button type="button" onClick={add} className={button} disabled={!district}>+ Agregar zona</button>
    {error && <p className="text-xs text-red-300">{error}</p>}
  </div>;
}

function CenterCard({ center, users, provinces, save, busy }: { center: Center; users: User[]; provinces: Province[]; save: (action: string, data?: Record<string,unknown>)=>Promise<boolean>; busy: boolean }) {
  const [editing,setEditing] = useState(false);
  const [zones,setZones] = useState(center.zones);
  const [userId,setUserId] = useState("");
  const [days,setDays] = useState(15);
  const [period,setPeriod] = useState("MONTHLY");
  const [amount,setAmount] = useState("");
  const [reference,setReference] = useState("");
  const [contractId,setContractId] = useState("");
  const [name,setName] = useState(center.name);
  const [email,setEmail] = useState(center.billingEmail||"");
  const linked = Boolean(center.mpPreapprovalId || center.checkoutState);
  const candidates = users.filter(u=>coversZones(center.zones,u.zones));
  async function checkout(plan: "MONTHLY"|"ANNUAL") {
    const amount = plan==="MONTHLY" ? center.monthlyCents : center.annualCents;
    if (!amount || !window.confirm(`Generar enlace recurrente de ${priceLabel(amount)} para ${center.name}? No se cambia el acceso actual ni se realiza un cobro desde esta pantalla.`)) return;
    await save("checkout",{plan,confirmedCents:amount});
  }
  return <article className="rounded-2xl border border-slate-700 bg-slate-900 p-4 space-y-4">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div><h2 className="text-lg font-black">{center.name}</h2><p className="text-xs text-slate-400">#{center.id} · {center.users.length} cuentas · {center.zones.length} zonas</p></div>
      <span className={`rounded-full px-3 py-1 text-sm font-bold ${centerHasAccess(center)?"bg-emerald-950 text-emerald-300":"bg-amber-950 text-amber-200"}`}>{status(center)}</span>
    </div>
    <div className="grid gap-2 sm:grid-cols-3 text-sm">
      <div className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-400">Plan</p><b>{labels[center.subscriptionPlan]||center.subscriptionPlan}</b></div>
      <div className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-400">Vigencia hasta</p><b>{center.subscriptionEndsAt?dateLabel(center.subscriptionEndsAt):centerHasAccess(center)&&center.subscriptionPlan==="COURTESY"?"Sin vencimiento":"Sin fecha"}</b></div>
      <div className="rounded-lg bg-slate-950 p-3"><p className="text-xs text-slate-400">Último cobro MP registrado</p><b>{dateLabel(center.mpLastPaymentAt)}</b></div>
    </div>
    <details className="rounded-xl border border-slate-700 p-3">
      <summary className="cursor-pointer font-bold">Datos y jurisdicciones</summary>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <label className="text-xs">Nombre<input className={control+" w-full mt-1"} value={name} onChange={e=>setName(e.target.value)}/></label>
        <label className="text-xs">Email de facturación<input className={control+" w-full mt-1"} type="email" value={email} onChange={e=>setEmail(e.target.value)}/></label>
      </div>
      <button disabled={busy} className={button+" mt-2"} onClick={()=>save("settings",{name,billingEmail:email})}>Guardar datos</button>
      <div className="mt-3 space-y-2">{!editing ? <><ul className="text-xs text-slate-300 space-y-1">{center.zones.map(z=><li key={zoneKey(z)}>📍 {zoneLabel(z)}</li>)}</ul><button className={button} onClick={()=>{setZones(center.zones);setEditing(true);}}>Editar jurisdicciones</button></>:
      <><ZoneEditor value={zones} onChange={setZones} provinces={provinces}/><div className="flex gap-2"><button className={primary} disabled={busy||!zones.length} onClick={async()=>{if(await save("zones",{zones}))setEditing(false);}}>Guardar zonas</button><button className={button} onClick={()=>setEditing(false)}>Cancelar</button></div></>}</div>
    </details>
    <details open className="rounded-xl border border-slate-700 p-3">
      <summary className="cursor-pointer font-bold">Usuarios de la licencia</summary>
      <div className="mt-3 space-y-2">
      {center.users.map(u=><div key={u.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-950 p-2 text-sm"><span>{u.name} · @{u.username}<br/><span className="text-xs text-slate-400">{u.role} · {u.active?"Cuenta activa":"Cuenta suspendida"}</span></span><button className="text-xs text-red-300 font-bold" disabled={busy} onClick={()=>{if(window.confirm("¿Desvincular? Recuperará su plan individual previo; verificá sus permisos.")) void save("unlink",{userId:u.id});}}>Desvincular</button></div>)}
      {!center.users.length && <p className="text-xs text-slate-400">Todavía no hay usuarios vinculados.</p>}
      <div className="flex flex-wrap gap-2"><select className={control+" flex-1 min-w-0"} aria-label="Usuario para vincular" value={userId} onChange={e=>setUserId(e.target.value)}><option value="">Seleccionar cuenta de prueba o cortesía</option>{candidates.map(u=><option key={u.id} value={u.id}>{u.name} (@{u.username})</option>)}</select><button className={primary} disabled={busy||!userId||!centerHasAccess(center)} onClick={async()=>{if(window.confirm("La cuenta pasará a usar la licencia de este centro sin cambiar su plan individual guardado. ¿Vincular?")&&await save("link",{userId:Number(userId)}))setUserId("");}}>Vincular</button></div>
      <a href="/admin/usuarios" className="text-xs font-bold text-cyan-200 underline">Crear usuario o editar sus permisos</a>
      </div>
    </details>
    <details open className="rounded-xl border border-slate-700 p-3">
      <summary className="cursor-pointer font-bold">Licencia y facturación</summary>
      <CustomPrices monthly={center.monthlyCents} annual={center.annualCents} disabled={busy} save={values=>save("prices",values)}/>
      <div className="mt-3 space-y-2">
        <div className="flex flex-wrap gap-2"><button className={button} disabled={busy||linked} onClick={()=>{if(window.confirm("¿Otorgar cortesía sin vencimiento?"))void save("COURTESY");}}>Cortesía</button><input aria-label="Días de prueba" type="number" min={1} max={90} className={control+" w-20"} value={days} onChange={e=>setDays(Number(e.target.value))}/><button className={button} disabled={busy||linked} onClick={()=>save("TRIAL",{days})}>Otorgar prueba</button><button className={button} disabled={busy||linked} onClick={()=>{if(window.confirm("¿Extender un mes sin registrar un pago?"))void save("MONTHLY");}}>+1 mes manual</button><button className={button} disabled={busy||linked} onClick={()=>{if(window.confirm("¿Extender un año sin registrar un pago?"))void save("ANNUAL");}}>+1 año manual</button></div>
        <p className="text-xs text-slate-400">Registrá únicamente pagos realmente recibidos, o extendé manualmente sin marcar un pago.</p>
        <div className="grid gap-2 sm:grid-cols-3"><select className={control} aria-label="Período" value={period} onChange={e=>setPeriod(e.target.value)}><option value="MONTHLY">Mensual</option><option value="ANNUAL">Anual</option></select><input className={control} aria-label="Monto cobrado" inputMode="decimal" placeholder="Monto recibido ARS" value={amount} onChange={e=>setAmount(e.target.value)}/><input className={control} placeholder="Referencia / recibo" aria-label="Referencia del pago" value={reference} onChange={e=>setReference(e.target.value)}/></div>
        <button className={primary} disabled={busy||linked||!amount||!reference} onClick={async()=>{if(window.confirm("¿Confirmás que este pago fue recibido? Si se registra, se extenderá la vigencia.")&&await save("manual-payment",{plan:period,amount,reference})){setAmount("");setReference("");}}}>Registrar pago manual</button>
      </div>
      <div className="mt-3 border-t border-slate-700 pt-3 space-y-2">
        <p className="font-bold text-sm">Mercado Pago <span className="font-normal text-xs text-slate-400">· {center.mpStatus||"No vinculado"}</span></p>
        {linked && <p className="text-xs text-amber-200">Existe una solicitud o contrato. Editar precios no modifica el débito ya contratado. La suspensión local tampoco cancela el contrato.</p>}
        {center.checkoutState && <p className="text-xs text-slate-400">Solicitud: {center.checkoutState} · {priceLabel(center.checkoutCents)} · {center.checkoutPlan}</p>}
        {center.mpStatus==="pending" && center.checkoutUrl && <a className="text-sm text-cyan-200 underline" href={center.checkoutUrl} target="_blank" rel="noopener noreferrer">Abrir enlace existente</a>}
        {linked && <div className="flex flex-wrap gap-2">
          {!center.mpPreapprovalId && <input className={control} value={contractId} onChange={e=>setContractId(e.target.value)} placeholder="ID del contrato en Mercado Pago" aria-label="ID del contrato" />}
          <button className={button} disabled={busy||(!center.mpPreapprovalId&&!contractId)} onClick={()=>save("reconcile",{contractId})}>Consultar contrato</button>
          <button className={button} disabled={busy||(!center.mpPreapprovalId&&!contractId)} onClick={()=>{if(window.confirm("Solo se desvincula un contrato ya cancelado en Mercado Pago. La vigencia abonada se conserva. ¿Continuar?"))void save("release",{contractId});}}>Desvincular cancelado</button>
        </div>}
        <div className="flex flex-wrap gap-2"><button className={primary} disabled={busy||linked||!center.monthlyCents||!center.billingEmail||!center.active} onClick={()=>checkout("MONTHLY")}>Generar enlace mensual</button><button className={primary} disabled={busy||linked||!center.annualCents||!center.billingEmail||!center.active} onClick={()=>checkout("ANNUAL")}>Generar enlace anual</button></div>
      </div>
    </details>
    <details className="rounded-xl border border-slate-700 p-3"><summary className="cursor-pointer font-bold">Actividad y cobros recientes</summary><div className="mt-2 space-y-2">{center.events.map(ev=><div key={ev.id} className="flex flex-wrap justify-between gap-1 rounded-lg bg-slate-950 p-2 text-xs"><span>{eventLabels[ev.action]||ev.action}{ev.reference&&<span className="block text-slate-500">{ev.reference}</span>}</span><span>{ev.amountCents!==null&&<b className="text-emerald-300 mr-2">{priceLabel(ev.amountCents)}</b>}{dateLabel(ev.createdAt)}</span></div>)}</div></details>
    <button className={button+" "+(center.active?"text-red-300":"text-emerald-300")} disabled={busy} onClick={()=>{if(window.confirm(center.active?"¿Suspender el acceso de todos los usuarios vinculados? No cancela Mercado Pago.":"¿Rehabilitar el centro? También necesita una licencia vigente."))void save(center.active?"disable":"enable");}}>{center.active?"Suspender acceso del centro":"Rehabilitar centro"}</button>
  </article>;
}
export default function CentrosPage() {
  const router=useRouter();
  const [centers,setCenters]=useState<Center[]>([]);
  const [users,setUsers]=useState<User[]>([]);
  const [provinces,setProvinces]=useState<Province[]>([]);
  const [name,setName]=useState("");
  const [email,setEmail]=useState("");
  const [zones,setZones]=useState<Zone[]>([]);
  const [monthlyPrice,setMonthly]=useState("");
  const [annualPrice,setAnnual]=useState("");
  const [query,setQuery]=useState("");
  const [error,setError]=useState("");
  const [message,setMessage]=useState("");
  const [checkoutUrl,setCheckoutUrl]=useState("");
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(true);
  async function load() {
    try {
      const r=await fetch("/api/admin/centros",{cache:"no-store"});
      if(r.status===403){router.replace("/admin");return;}
      const d=await r.json();
      if(!r.ok||!d.success) throw new Error(d.error||"No se pudieron cargar los centros.");
      setCenters(d.centers);setUsers(d.eligibleUsers);
    } catch(e) {setError(e instanceof Error?e.message:"Error de conexión.");}
    finally{setLoading(false);}
  }
  useEffect(()=>{void load();fetch("/api/admin/jurisdictions",{cache:"no-store"}).then(r=>r.json()).then(d=>{if(d.success)setProvinces(d.provinces);}).catch(()=>setError("No se pudieron cargar provincias."));},[]);
  async function mutate(method:string,body:Record<string,unknown>){
    setBusy(true);setError("");setMessage("");setCheckoutUrl("");
    try {
      const r=await fetch("/api/admin/centros",{method,headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const d=await r.json();
      if(!r.ok||!d.success)throw new Error(d.error||"No se pudo guardar.");
      if(d.checkoutUrl)setCheckoutUrl(d.checkoutUrl);setMessage("Cambios guardados.");await load();return true;
    }catch(e){setError(e instanceof Error?e.message:"No se confirmó el cambio. Actualizá antes de reintentar.");await load();return false;}finally{setBusy(false);}
  }
  return <main className="min-h-screen bg-slate-950 p-3 text-white md:p-6">
    <div className="mx-auto max-w-[1600px] space-y-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4"><div><p className="text-xs font-bold tracking-widest text-cyan-300">ADMINISTRACIÓN GENERAL</p><h1 className="text-2xl font-black">Centros y licencias</h1></div><div className="flex gap-2"><a className={button} href="/admin/usuarios">Usuarios</a><a className={button} href="/admin">← Monitoreo</a></div></header>
      <div className="grid grid-cols-3 gap-2">{[["Centros",centers.length],["Habilitados",centers.filter(c=>centerHasAccess(c)).length],["Sin acceso",centers.filter(c=>!centerHasAccess(c)).length]].map(([label,count])=><div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-3"><p className="text-xs text-slate-400">{label}</p><p className="text-2xl font-black">{count}</p></div>)}</div>
      {error&&<p role="alert" className="rounded-xl border border-red-800 bg-red-950 p-3 text-sm text-red-200">{error}</p>}
      {message&&<p role="status" className="rounded-xl border border-emerald-800 bg-emerald-950 p-3 text-sm text-emerald-200">{message} {checkoutUrl&&<a href={checkoutUrl} className="underline" target="_blank" rel="noopener noreferrer">Abrir enlace Mercado Pago</a>}</p>}
      <div className="grid gap-4 lg:grid-cols-[minmax(300px,0.8fr)_minmax(0,1.6fr)] items-start">
        <form className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3" onSubmit={async e=>{e.preventDefault();if(await mutate("POST",{name,billingEmail:email,zones,monthlyPrice,annualPrice})){setName("");setEmail("");setZones([]);setMonthly("");setAnnual("");}}}>
          <h2 className="font-black">Nuevo centro de monitoreo</h2>
          <label className="block text-xs">Nombre del centro<input required value={name} onChange={e=>setName(e.target.value)} className={control+" mt-1 w-full"}/></label>
          <label className="block text-xs">Email de facturación (opcional)<input type="email" value={email} onChange={e=>setEmail(e.target.value)} className={control+" mt-1 w-full"}/></label>
          <div className="grid grid-cols-2 gap-2"><label className="text-xs">Precio mensual ARS<input value={monthlyPrice} onChange={e=>setMonthly(e.target.value)} className={control+" mt-1 w-full"} inputMode="decimal"/></label><label className="text-xs">Precio anual ARS<input value={annualPrice} onChange={e=>setAnnual(e.target.value)} className={control+" mt-1 w-full"} inputMode="decimal"/></label></div>
          <h3 className="text-sm font-bold">Jurisdicciones</h3><ZoneEditor value={zones} onChange={setZones} provinces={provinces}/>
          <p className="text-xs text-slate-400">Se crea sin acceso hasta que habilites una licencia. Las cuentas existentes no se vinculan automáticamente.</p>
          <button className={primary+" w-full"} disabled={busy||!zones.length||name.trim().length<2}>Crear centro</button>
        </form>
        <section className="space-y-3"><div className="flex gap-2"><input aria-label="Buscar centros" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Buscar centro..." className={control+" flex-1"}/><button className={button} disabled={busy} onClick={()=>void load()}>Actualizar</button></div>
          {loading?<p className="text-slate-400">Cargando centros...</p>:centers.length===0?<div className="rounded-2xl bg-slate-900 p-5 text-sm text-slate-400">Todavía no hay centros. Creá el primero para asignarle una licencia y sus usuarios.</div>:centers.filter(c=>c.name.toLocaleLowerCase("es-AR").includes(query.toLocaleLowerCase("es-AR"))).map(c=><CenterCard key={c.id} center={c} provinces={provinces} users={users} busy={busy} save={(action,data)=>mutate("PATCH",{id:c.id,updatedAt:c.updatedAt,action,...data})}/>)}
        </section>
      </div>
    </div>
  </main>;
}
