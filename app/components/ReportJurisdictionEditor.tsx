"use client";
import { useEffect, useState } from "react";
import { missingJurisdiction, validReportCoordinates } from "@/lib/reportJurisdiction.mjs";

type Report = {id:number;province?:string|null;district?:string|null;locality?:string|null;latitude:number|null;longitude:number|null};
type Result = {id:number;province:string;district:string;locality:string|null;updatedAt:string};
type Province = {id:string;nombre:string};

export default function ReportJurisdictionEditor({report,onSaved}:{report:Report;onSaved:(report:Result)=>void}) {
  const [open,setOpen] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [provinces,setProvinces] = useState<Province[]>([]);
  const [provinceId,setProvinceId] = useState("");
  const [districts,setDistricts] = useState<string[]>([]);
  const [district,setDistrict] = useState("");
  const [localities,setLocalities] = useState<{id:string;name:string}[]>([]);
  const [locality,setLocality] = useState("");
  const missing = missingJurisdiction(report);

  useEffect(()=>{
    if (!open) return;
    const controller = new AbortController();
    fetch("/api/admin/jurisdictions",{cache:"no-store",signal:controller.signal})
      .then(r=>r.json()).then(d=>{if(!controller.signal.aborted && d.success) {setProvinces(d.provinces);setProvinceId(d.provinces.find((p:Province)=>p.nombre===report.province)?.id??"");}})
      .catch(()=>{if(!controller.signal.aborted)setNotice("No se pudo cargar el catálogo.");});
    return()=>controller.abort();
  },[open,report.province]);

  useEffect(()=>{
    if(!open||!provinceId)return;
    const controller=new AbortController();
    fetch("/api/admin/jurisdictions?provinceId="+encodeURIComponent(provinceId),{cache:"no-store",signal:controller.signal})
      .then(r=>r.json()).then(d=>{if(!controller.signal.aborted&&d.success){setDistricts(d.districts);setDistrict(d.districts.includes(report.district)?(report.district??""):"");}})
      .catch(()=>{if(!controller.signal.aborted)setNotice("No se pudieron consultar los partidos.");});
    return()=>controller.abort();
  },[open,provinceId,report.district]);

  useEffect(()=>{
    if(!open||!provinceId||!district)return;
    const controller=new AbortController();
    fetch("/api/admin/jurisdictions?provinceId="+encodeURIComponent(provinceId)+"&district="+encodeURIComponent(district),{cache:"no-store",signal:controller.signal})
      .then(r=>r.json()).then(d=>{if(!controller.signal.aborted&&d.success){setLocalities(d.localities);setLocality(d.localities.some((l:{name:string})=>l.name===report.locality)?(report.locality??""):"");}})
      .catch(()=>{if(!controller.signal.aborted)setNotice("No se pudieron consultar las localidades.");});
    return()=>controller.abort();
  },[open,provinceId,district,report.locality]);

  async function send(body:Record<string,unknown>){
    setBusy(true);setNotice("");
    try{
      const r=await fetch("/api/admin/report-jurisdiction",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
      const data=await r.json();
      const result = body.action==="recover" ? data.results?.[0] : data;
      if(!r.ok||!result?.success){setNotice(result?.error||data.error||"No se pudo completar la jurisdicción.");return;}
      onSaved(result.report);
      setOpen(false);
      setNotice("Jurisdicción guardada.");
    }catch{setNotice("No se confirmó el cambio. Actualizá el panel antes de repetirlo.");}
    finally{setBusy(false);}
  }
  if (!missing && report.locality) return <p className="text-xs text-emerald-300">Jurisdicción: {[report.locality,report.district,report.province].filter(Boolean).join(" · ")}</p>;
  const zone={province:provinces.find(p=>p.id===provinceId)?.nombre??"",district,locality:locality||null};
  return <div className="rounded-xl border border-amber-700/50 bg-amber-950/25 p-3 space-y-2">
    <p className="text-xs font-bold text-amber-200">{missing?"⚠ Sin jurisdicción completa":"Localidad no confirmada"}</p>
    <p className="text-xs text-slate-300">{[report.province,report.district,report.locality].filter(Boolean).join(" · ")||"Sin asignar"}</p>
    {validReportCoordinates(report)?<p className="text-xs text-slate-400">GPS: {report.latitude?.toFixed(5)}, {report.longitude?.toFixed(5)}. Verificá la ubicación en el mapa antes de asignar.</p>:<p className="text-xs text-amber-200">Sin GPS válido. Solo asigná si tenés evidencia suficiente de la ubicación.</p>}
    <div className="flex flex-wrap gap-2">
      {missing&&validReportCoordinates(report)&&<button disabled={busy} onClick={()=>void send({action:"recover",ids:[report.id]})} className="rounded-lg border border-cyan-700 px-3 py-2 text-xs font-bold text-cyan-200 disabled:opacity-50">{busy?"Consultando…":"Recuperar por GPS"}</button>}
      <button disabled={busy} onClick={()=>setOpen(v=>!v)} className="rounded-lg border border-amber-700 px-3 py-2 text-xs font-bold text-amber-200">{open?"Cerrar selección":"Asignar manualmente"}</button>
    </div>
    {notice&&<p role="status" className="text-xs text-amber-100">{notice}</p>}
    {open&&<div className="grid gap-2">
      <select aria-label="Provincia del reporte" value={provinceId} disabled={busy} onChange={e=>{setProvinceId(e.target.value);setDistrict("");setLocality("");setDistricts([]);setLocalities([]);}} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm"><option value="">Seleccionar provincia</option>{provinces.map(p=><option key={p.id} value={p.id}>{p.nombre}</option>)}</select>
      <select aria-label="Partido del reporte" value={district} disabled={busy||!provinceId} onChange={e=>{setDistrict(e.target.value);setLocality("");setLocalities([]);}} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm"><option value="">Seleccionar partido/municipio</option>{districts.map(d=><option key={d}>{d}</option>)}</select>
      <select aria-label="Localidad del reporte" value={locality} disabled={busy||!district} onChange={e=>setLocality(e.target.value)} className="rounded-lg border border-slate-700 bg-slate-950 p-2 text-sm"><option value="">Localidad no confirmada (solo partido)</option>{localities.map(l=><option key={l.id} value={l.name}>{l.name}</option>)}</select>
      <button disabled={busy||!zone.province||!zone.district||(!missing&&!zone.locality)} className="rounded-lg bg-cyan-800 p-2 text-sm font-bold disabled:opacity-40" onClick={()=>{if(window.confirm("Confirmá que el reporte pertenece a "+[zone.locality,zone.district,zone.province].filter(Boolean).join(" · ")+". Los centros autorizados de esta jurisdicción podrán acceder al reporte. No se enviarán nuevas notificaciones."))void send({action:"assign",id:report.id,zone,confirmed:true});}}>Confirmar jurisdicción</button>
    </div>}
  </div>;
}
