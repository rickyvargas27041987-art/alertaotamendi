import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { createClient } from "@supabase/supabase-js";
import { prisma } from "@/lib/prisma";
import { getMonitorActor } from "@/lib/monitorAuth";
import { isRetentionCandidate } from "@/lib/reportDesk.mjs";
import { ownedMediaPath } from "@/lib/reportMediaRetention.mjs";

export const maxDuration=60;
const headers={"Cache-Control":"private, no-store"};
const failure=(message:string,status=409)=>NextResponse.json({success:false,error:message},{status,headers});
type Db=Prisma.TransactionClient;
async function hasCaseLinks(db:Db,id:number,paths:string[]) {
  const references=paths.map(path=>({contains:path,mode:"insensitive" as const}));
  const [pets,incidents,responses,operationalAudit,watches,vehicleMatches,matches,patterns,targets,scans,otherReports]=await Promise.all([
    db.petReport.count({where:{reportId:id}}),
    db.operationalIncident.count({where:{reportId:id}}),
    db.operationalResponseState.count({where:{reportId:id}}),
    db.operationalAuditLog.count({where:{reportId:id}}),
    db.vehicleWatch.count({where:{OR:[{sourceReportId:id},...references.map(imageUrl=>({imageUrl}))]}}),
    db.vehicleMatch.count({where:{OR:[{reportId:id},{sourceReportId:id},...references.map(imageUrl=>({imageUrl}))]}}),
    db.trackingMatch.count({where:{OR:[{reportId:id},...references.map(reportImageUrl=>({reportImageUrl}))]}}),
    db.personPatternAlert.count({where:{OR:[{triggerReportId:id},{reportIds:{has:id}}]}}),
    db.trackingTarget.count({where:{OR:references.map(imageUrl=>({imageUrl}))}}),
    db.trackingScan.count({where:{reportId:id,status:{not:"complete"}}}),
    db.report.count({where:{id:{not:id},OR:references.flatMap(filter=>[{imageUrl:filter},{videoUrl:filter},{audioUrl:filter}])}}),
  ]);
  return [pets,incidents,responses,operationalAudit,watches,vehicleMatches,matches,patterns,targets,scans,otherReports].some(n=>n>0);
}

export async function POST(request:Request) {
  const actor=await getMonitorActor();
  if(actor?.role!=="ADMIN")return failure("Solo el superadministrador puede depurar archivos.",403);
  const body=await request.json().catch(()=>null);
  const id=body?.id;
  if(!Number.isSafeInteger(id)||id<=0||!["preview","cleanup"].includes(body?.action))return failure("Solicitud inválida.",400);
  const base=process.env.NEXT_PUBLIC_SUPABASE_URL, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!base||!key)return failure("El almacenamiento seguro no está configurado.",503);
  try {
    const plan=await prisma.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM "Report" WHERE id = ${id} FOR UPDATE`;
      const report=await tx.report.findUnique({where:{id}});
      if(!report||!isRetentionCandidate(report))throw new Error("Solo reportes cerrados de más de siete días y descartados o resueltos de prioridad normal.");
      if(report.assignedToId)throw new Error("El reporte tiene un responsable asignado. Se conserva.");
      const urls=[report.imageUrl,report.videoUrl,report.audioUrl].filter((url):url is string=>Boolean(url));
      const paths=urls.map(url=>ownedMediaPath(url,base));
      if(paths.some(path=>!path))throw new Error("Uno o más archivos no se reconocen como propios del almacenamiento seguro. Se conservan.");
      const unique=[...new Set(paths as string[])].sort();
      // Serializes reuse of these exact app-owned files with report creation.
      for(const path of unique) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${path}, 0))`;
      const pending=await tx.reportMediaCleanup.findMany({where:{reportId:id,status:"pending"},select:{id:true,path:true}});
      const allPaths=[...new Set([...unique,...pending.map(j=>j.path)])];
      if(await hasCaseLinks(tx,id,allPaths))throw new Error("El reporte o sus archivos tienen vínculos operativos, coincidencias o referencias compartidas. Se conservan.");
      const fingerprint=createHash("sha256").update(JSON.stringify(allPaths.sort())).digest("hex");
      if(body.action==="preview")return {count:allPaths.length,queued:pending.length,jobs:pending,fingerprint};
      if(body.confirmed!==true||body.expectedCount!==allPaths.length||body.fingerprint!==fingerprint||allPaths.length===0)throw new Error("La cantidad de archivos cambió. Volvé a revisar antes de confirmar.");
      if(unique.length){
        for(const path of unique)await tx.reportMediaCleanup.create({data:{reportId:id,path}});
        // Keep the report itself and the audit trail; remove evidence links only
        // after durable cleanup jobs have been inserted atomically.
        await tx.report.update({where:{id},data:{imageUrl:null,videoUrl:null,audioUrl:null}});
        await tx.auditLog.create({data:{userId:actor.id,actorName:actor.name,actorUsername:actor.username,reportId:id,action:"REPORT_MEDIA_CLEANUP_APPROVED",details:JSON.stringify({files:unique.length,status:report.status,priority:report.aiPriority})}});
      }
      const jobs=await tx.reportMediaCleanup.findMany({where:{reportId:id,status:"pending"},select:{id:true,path:true}});
      return {count:jobs.length,queued:jobs.length,jobs,fingerprint};
    },{isolationLevel:Prisma.TransactionIsolationLevel.ReadCommitted});
    if(body.action==="preview")return NextResponse.json({success:true,count:plan.count,queued:plan.queued,fingerprint:plan.fingerprint},{headers});

    const storage=createClient(base,key,{auth:{persistSession:false,autoRefreshToken:false},global:{fetch:(input,init)=>fetch(input,{...init,signal:AbortSignal.timeout(8000)})}}).storage.from("alertas");
    let removed=0;
    for(const job of plan.jobs){
      // Recheck case references immediately before removal. Pending jobs
      // survive transient storage failures and are retried only explicitly.
      try {
        const complete=await prisma.$transaction(async tx=>{
          // Only an explicitly selected, closed historic report is locked.
          // This prevents reopening or creating a watch while storage is deleting.
          await tx.$queryRaw`SELECT id FROM "Report" WHERE id = ${id} FOR UPDATE`;
          const report=await tx.report.findUnique({where:{id}});
          const queued=await tx.reportMediaCleanup.findUnique({where:{id:job.id}});
          if(!report||!queued||queued.status!=="pending"||!isRetentionCandidate(report)||report.assignedToId||await hasCaseLinks(tx,id,[job.path]))return false;
          const result=await storage.remove([job.path]);
          if(result.error)return false;
          await tx.reportMediaCleanup.update({where:{id:job.id},data:{status:"complete",completedAt:new Date()}});
          return true;
        },{timeout:12000});
        if(complete)removed++;
      }catch{/* durable pending job can be retried */}
    }
    return NextResponse.json({success:true,removed,remaining:await prisma.reportMediaCleanup.count({where:{reportId:id,status:"pending"}})},{headers});
  }catch(e){
    console.error("Report retention:",e instanceof Error?e.name:"Error");
    // Only known policy messages are returned; never disclose database details.
    const message=e instanceof Error?e.message:"";
    const known=["Solo reportes","El reporte","Uno o más","La cantidad"].some(p=>message.startsWith(p));
    return failure(known?message:"No se confirmó la depuración. Reintentá desde el panel; los trabajos pendientes quedan registrados.");
  }
}
