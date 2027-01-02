"use client";
import { useEffect, useState, type FormEvent } from "react";
type Status = { mode: "OFF"|"OPTIONAL"|"REQUIRED"; account: {email: string; verifiedAt: string} | null; suspended: boolean };
export default function CuentaPage() {
  const [status,setStatus] = useState<Status|null>(null);
  const [email,setEmail] = useState("");
  const [code,setCode] = useState("");
  const [sent,setSent] = useState(false);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const [notice,setNotice] = useState("");
  const [cooldown,setCooldown] = useState(0);
  const [returnTo,setReturnTo] = useState("/");
  async function load() {
    try {
      const res = await fetch("/api/cuenta",{cache:"no-store"});
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "No se pudo consultar la cuenta.");
      setStatus(data);
    } catch(e) { setError(e instanceof Error ? e.message : "Sin conexión."); }
  }
  useEffect(()=>{ const next=new URLSearchParams(window.location.search).get("volver"); setReturnTo(next === "reportes" ? "/mis-reportes" : "/"); void load(); },[]);
  useEffect(()=>{ if(cooldown <= 0)return; const timer=window.setTimeout(()=>setCooldown(c=>Math.max(0,c-1)),1000); return ()=>clearTimeout(timer); },[cooldown]);
  async function act(action:"send"|"verify"|"logout") {
    if(busy) return;
    setBusy(true);setError("");setNotice("");
    try {
      const res=await fetch("/api/cuenta",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({action,email,code})});
      const data=await res.json();
      if(!res.ok || !data.success) throw new Error(data.error || "No se pudo completar la operación.");
      if(action==="send"){setSent(true);setCooldown(60);setCode("");setNotice("Enviamos un código a tu correo. Revisá también correo no deseado.");}
      if(action==="verify"){setSent(false);setCode("");setNotice("¡Correo verificado! Ya podés usar tu cuenta.");await load();}
      if(action==="logout"){setSent(false);setCode("");setEmail("");setStatus(s=>s?{...s,account:null}:null);await load();}
    } catch(e) {setError(e instanceof Error?e.message:"Sin conexión. Reintentá.");}
    finally{setBusy(false);}
  }
  function submit(event:FormEvent){event.preventDefault();void act(sent?"verify":"send");}
  return <main className="min-h-dvh bg-slate-950 text-white px-4 py-5">
    <div className="mx-auto max-w-md space-y-4">
      <header className="flex items-center gap-3"><a href={returnTo} className="grid h-11 w-11 place-items-center rounded-xl border border-slate-700 bg-slate-900 text-xl" aria-label="Volver">←</a><div><h1 className="text-2xl font-black">Mi cuenta</h1><p className="text-sm text-slate-400">Alerta OTAM · Comunidad</p></div></header>
      {!status && !error && <p role="status" className="text-sm text-slate-400">Consultando cuenta…</p>}
      {error && <div role="alert" className="rounded-xl border border-red-500/40 bg-red-950/40 p-3 text-sm text-red-100">{error}{!status && <button className="ml-2 underline" onClick={()=>void load()}>Reintentar</button>}</div>}
      {notice && <p role="status" className="rounded-xl border border-emerald-500/40 bg-emerald-950/30 p-3 text-sm text-emerald-100">{notice}</p>}
      {status?.account ? <section className="space-y-3 rounded-2xl border border-emerald-700/60 bg-slate-900 p-4">
        <p className="font-black text-emerald-300">✓ Correo verificado</p><p className="break-all text-sm">{status.account.email}</p>
        <p className="text-sm text-slate-400">Tus próximos reportes quedarán vinculados a esta cuenta. Podés iniciar sesión en otro dispositivo con el mismo correo.</p>
        <a href={returnTo} className="block rounded-xl bg-emerald-600 p-3 text-center font-black">Continuar</a><a href="/mis-reportes" className="block rounded-xl border border-slate-700 p-3 text-center font-bold">Mis reportes</a>
        <button disabled={busy} onClick={()=>void act("logout")} className="w-full rounded-xl border border-slate-700 p-3 text-sm font-bold text-red-200">Cerrar sesión</button>
      </section> : status?.mode === "OFF" ? <section className="rounded-2xl border border-slate-800 bg-slate-900 p-4 text-sm text-slate-300">El registro todavía no está habilitado. Podés seguir utilizando la app sin cuenta.</section> : status && <form onSubmit={submit} className="space-y-4 rounded-2xl border border-slate-700 bg-slate-900 p-4">
        <div><h2 className="text-xl font-black">{sent?"Verificá tu correo":"Ingresá o creá tu cuenta"}</h2><p className="mt-1 text-sm text-slate-400">{sent?"Ingresá los seis dígitos que recibiste por correo.":"Sin contraseña: te enviaremos un código de verificación."}</p></div>
        <label className="block text-sm font-bold">Correo electrónico<input type="email" autoComplete="email" required maxLength={254} disabled={sent||busy} value={email} onChange={e=>setEmail(e.target.value)} placeholder="nombre@correo.com" className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-base disabled:opacity-70"/></label>
        {sent && <label className="block text-sm font-bold">Código de verificación<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e=>setCode(e.target.value.replace(/\D/g,"").slice(0,6))} placeholder="000000" disabled={busy} className="mt-1 w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-3 text-center text-2xl tracking-widest"/></label>}
        <button type="submit" disabled={busy || (sent&&code.length!==6)} className="min-h-12 w-full rounded-xl bg-red-600 px-3 py-3 font-black disabled:opacity-50">{busy?"Procesando…":sent?"Verificar código":"Enviar código"}</button>
        {sent && <div className="flex gap-2"><button type="button" disabled={busy||cooldown>0} onClick={()=>void act("send")} className="flex-1 rounded-xl border border-slate-700 p-2 text-sm disabled:opacity-50">{cooldown>0?"Reenviar en "+cooldown+" s":"Reenviar código"}</button><button type="button" disabled={busy} onClick={()=>{setSent(false);setCode("");setError("");setNotice("");}} className="flex-1 rounded-xl border border-slate-700 p-2 text-sm">Cambiar correo</button></div>}
        <p className="text-xs text-slate-400">Tu correo no se publica. Al continuar aceptás el tratamiento descrito en la <a className="text-sky-300 underline" href="/privacidad">política de privacidad</a>.</p>
      </form>}
      <p className="rounded-xl border border-amber-600/40 bg-amber-950/20 p-3 text-xs text-amber-100">Ante una emergencia real, contactá directamente a los servicios oficiales. No esperes la verificación de la cuenta.</p>
    </div>
  </main>;
}
