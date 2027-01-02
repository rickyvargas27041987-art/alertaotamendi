"use client";
import {useState} from "react";
export default function ReportRetentionButton({id,onSaved}:{id:number;onSaved:()=>void}){
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState("");
  async function request(action:string,extra:Record<string,unknown>={}){
    const response=await fetch("/api/admin/report-retention",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({id,action,...extra})});
    const data=await response.json();
    if(!response.ok||!data.success)throw new Error(data.error||"No se confirmó la operación.");
    return data;
  }
  async function run(){
    setBusy(true);setNotice("");
    try{
      const preview=await request("preview");
      if(!preview.count){setNotice("No hay archivos adjuntos para depurar.");return;}
      if(!window.confirm(`Reporte #${id}: ${preview.count} archivo(s) elegibles. Se eliminarán del almacenamiento de forma irreversible; se conservarán los datos del reporte y la auditoría. ¿Confirmás?`))return;
      const data=await request("cleanup",{confirmed:true,expectedCount:preview.count,fingerprint:preview.fingerprint});
      setNotice(`${data.removed} archivo(s) retirados. ${data.remaining?data.remaining+" pendientes: reintentá luego.":"Depuración completa."}`);
      onSaved();
    }catch(e){setNotice(e instanceof Error?e.message:"No se confirmó la operación.");}
    finally{setBusy(false);}
  }
  return <div className="space-y-1">
    <button disabled={busy} onClick={()=>void run()} className="rounded-lg border border-red-800 bg-red-950/30 px-3 py-1.5 text-xs font-bold text-red-200 disabled:opacity-50">{busy?"Comprobando…":"Revisar y depurar archivos"}</button>
    {notice&&<p role="status" className="text-xs text-amber-200">{notice}</p>}
  </div>;
}
