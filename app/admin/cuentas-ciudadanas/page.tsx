"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
type Account={id:string;email:string;active:boolean;createdAt:string;lastLoginAt:string|null;suspendedAt:string|null;_count:{reports:number;tips:number}};
type Data={mode:"OFF"|"OPTIONAL"|"REQUIRED";accounts:Account[];total:number;active:number;filtered:number;page:number};
const modes={OFF:"Deshabilitado",OPTIONAL:"Registro opcional",REQUIRED:"Registro obligatorio"};
const date=(v:string|null)=>v?new Date(v).toLocaleString("es-AR",{dateStyle:"short",timeStyle:"short"}):"—";
export default function CitizenAdminPage(){
 const [data,setData]=useState<Data|null>(null),[search,setSearch]=useState(""),[q,setQ]=useState(""),[page,setPage]=useState(1),[error,setError]=useState(""),[message,setMessage]=useState(""),[busy,setBusy]=useState(false);
 const load=useCallback(async()=>{
  try{const res=await fetch("/api/admin/cuentas-ciudadanas?"+new URLSearchParams({q,page:String(page)}),{cache:"no-store"});const result=await res.json();if(!res.ok||!result.success)throw new Error(result.error||"No autorizado.");setData(result);}
  catch(e){setError(e instanceof Error?e.message:"Sin conexión.");setData(null);}
 },[q,page]);
 useEffect(()=>{setError("");void load();},[load]);
 async function change(body:object,confirmText:string){
  if(busy||!window.confirm(confirmText))return;setBusy(true);setError("");setMessage("");
  try{const res=await fetch("/api/admin/cuentas-ciudadanas",{method:"PATCH",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});const result=await res.json();if(!res.ok||!result.success)throw new Error(result.error||"No se pudo guardar.");setMessage("Cambio guardado.");await load();}
  catch(e){setError(e instanceof Error?e.message:"Sin conexión.");}finally{setBusy(false);}
 }
 function find(e:FormEvent){e.preventDefault();setPage(1);setQ(search.trim());}
 return <main className="min-h-dvh bg-slate-950 text-white p-3 sm:p-5">
 <div className="mx-auto max-w-6xl space-y-4">
 <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900 p-4"><div><p className="text-xs font-bold text-cyan-300">ADMINISTRACIÓN NACIONAL</p><h1 className="text-2xl font-black">Cuentas ciudadanas</h1><p className="text-sm text-slate-400">Registro verificado, acceso a reportes y seguridad.</p></div><a href="/admin" className="rounded-xl border border-slate-700 px-3 py-2 font-bold">← Monitoreo</a></header>
 {error&&<p role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-red-100">{error}</p>}
 {message&&<p role="status" className="rounded-xl border border-emerald-700 bg-emerald-950/40 p-3 text-emerald-100">{message}</p>}
 {!data&&!error&&<p className="text-slate-400">Cargando…</p>}
 {data&&<>
 <section className="grid grid-cols-3 gap-2">{[["Registradas",data.total],["Activas",data.active],["Suspendidas",data.total-data.active]].map(([label,value])=><div key={label} className="rounded-xl border border-slate-800 bg-slate-900 p-3"><p className="text-xs text-slate-400">{label}</p><p className="text-2xl font-black">{value}</p></div>)}</section>
 <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
 <h2 className="font-black">Modo de acceso: <span className="text-cyan-200">{modes[data.mode]}</span></h2>
 <p className="text-sm text-slate-300">Configurá primero el envío de códigos por correo en Supabase. Habilitá el registro opcional y probá una cuenta. Solo después exigí la verificación para reportar, adjuntar evidencias y colaborar. El mapa, los servicios y las alertas siguen siendo públicos.</p>
 <div className="flex flex-wrap gap-2">{(Object.keys(modes) as Array<keyof typeof modes>).map(mode=><button key={mode} disabled={busy||mode===data.mode} className={`rounded-xl border px-3 py-2 text-sm font-bold disabled:opacity-50 ${mode==="REQUIRED"?"border-red-600 bg-red-950":"border-cyan-700 bg-cyan-950"}`} onClick={()=>void change({action:"mode",mode},mode==="REQUIRED"?"¿Exigir correo verificado para todos los nuevos reportes y aportes del país? Verificá antes que funciona el envío de códigos.":`¿Cambiar el modo a ${modes[mode]}?`)}>{modes[mode]}</button>)}</div>
 <p className="text-xs text-amber-200">En modo opcional o deshabilitado, una persona suspendida podría seguir enviando como invitada. Para impedirlo, el registro debe ser obligatorio.</p>
 </section>
 <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
 <form onSubmit={find} className="flex gap-2"><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar por correo electrónico" className="min-w-0 flex-1 rounded-xl border border-slate-700 bg-slate-950 p-3 text-sm"/><button className="rounded-xl bg-cyan-800 px-4 font-bold">Buscar</button></form>
 <p className="text-xs text-slate-400">{data.filtered} cuentas encontradas</p>
 {!data.accounts.length&&<p className="rounded-xl bg-slate-950 p-4 text-center text-slate-400">Todavía no hay cuentas que coincidan.</p>}
 {data.accounts.map(a=><article key={a.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-800 bg-slate-950 p-3"><div className="min-w-0 flex-1"><p className="break-all font-bold">{a.email}</p><p className={`text-sm font-bold ${a.active?"text-emerald-400":"text-red-300"}`}>{a.active?"Verificada · Activa":"Suspendida"}</p><p className="mt-1 text-xs text-slate-400">Registro: {date(a.createdAt)} · Último acceso: {date(a.lastLoginAt)}</p><p className="mt-1 text-xs text-slate-300">{a._count.reports} reportes conservados · {a._count.tips} aportes conservados</p></div><button disabled={busy} className={`rounded-xl border px-3 py-2 text-sm font-bold ${a.active?"border-red-600 text-red-200":"border-emerald-700 text-emerald-200"}`} onClick={()=>void change({action:"active",id:a.id,active:!a.active},a.active?"¿Suspender esta cuenta? Se cerrarán sus sesiones.":"¿Rehabilitar esta cuenta? Podrá verificar su correo nuevamente.")}>{a.active?"Suspender":"Rehabilitar"}</button></article>)}
 <nav className="flex justify-between items-center"><button className="rounded-xl border border-slate-700 p-2 disabled:opacity-40" disabled={page<=1} onClick={()=>setPage(p=>p-1)}>← Anterior</button><span className="text-xs text-slate-400">Página {page}</span><button className="rounded-xl border border-slate-700 p-2 disabled:opacity-40" disabled={page*50>=data.filtered} onClick={()=>setPage(p=>p+1)}>Siguiente →</button></nav>
 </section>
 </>}
 </div></main>;
}
