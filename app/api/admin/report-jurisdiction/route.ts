import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMonitorActor, type MonitorActor } from "@/lib/monitorAuth";
import { resolveJurisdiction, type Jurisdiction } from "@/lib/jurisdiction";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";
import { canonicalJurisdiction, missingJurisdiction, sameKnownJurisdiction, validReportCoordinates } from "@/lib/reportJurisdiction.mjs";

export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };
const error = (message:string, status:number) => NextResponse.json({ success:false, error:message },{status,headers});
const validId = (id:unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;

async function repair(id:number, actor:MonitorActor, manual?:Jurisdiction) {
  const report = await prisma.report.findUnique({where:{id},select:{
    id:true,latitude:true,longitude:true,province:true,district:true,locality:true,createdAt:true,
  }});
  if (!report) return {id,success:false,error:"Reporte no encontrado."};
  // Full district assignments are immutable here. A known district can only
  // receive a manually confirmed missing locality, not be transferred.
  if (!missingJurisdiction(report) && (!manual || report.locality)) return {id,success:false,error:"La jurisdicción ya está asignada."};
  if (!manual && Date.now()-report.createdAt.getTime()<60_000) return {id,success:false,error:"La geolocalización inicial todavía puede estar procesándose. Reintentá en un minuto."};
  if (!manual && !validReportCoordinates(report)) return {id,success:false,error:"No hay coordenadas válidas; requiere revisión manual."};
  const raw = manual ?? await resolveJurisdiction(report.latitude!,report.longitude!);
  const zone = canonicalJurisdiction(raw,localidadesArgentina);
  if (!zone || (manual?.locality && !zone.locality) || !sameKnownJurisdiction(report,zone)) return {id,success:false,error:"No se pudo confirmar una jurisdicción compatible. Revisá la ubicación y el catálogo."};
  if (!missingJurisdiction(report) && !zone.locality) return {id,success:false,error:"Seleccioná una localidad para completar el distrito existente."};
  return prisma.$transaction(async tx => {
    // Lock before validating the original values; concurrent enrichment cannot
    // overwrite a completed assignment. Preserve existing operational relationships.
    await tx.$queryRaw`SELECT id FROM "Report" WHERE id = ${id} FOR UPDATE`;
    const current = await tx.report.findUnique({where:{id},select:{
      province:true,district:true,locality:true,latitude:true,longitude:true,assignedToId:true,
      _count:{select:{operationalIncidents:true}},petReport:{select:{communitySearch:{select:{id:true}}}},
    }});
    if (!current || (["province","district","locality","latitude","longitude"] as const).some(key=>current[key]!==report[key])) {
      return {id,success:false,error:"El reporte cambió durante la revisión. Actualizá y reintentá."};
    }
    if (current.assignedToId || current._count.operationalIncidents || current.petReport?.communitySearch) {
      return {id,success:false,error:"Tiene una asignación operativa o publicación vinculada. Requiere revisión específica; no se modificó."};
    }
    const updated = await tx.report.update({where:{id},data:zone,select:{id:true,province:true,district:true,locality:true,updatedAt:true}});
    await tx.trackingMatch.updateMany({where:{reportId:id},data:{reportProvince:zone.province,reportDistrict:zone.district,reportLocality:zone.locality}});
    await tx.auditLog.create({data:{userId:actor.id,actorName:actor.name,actorUsername:actor.username,reportId:id,
      action:"REPORT_JURISDICTION_ASSIGNED",details:JSON.stringify({source:manual?"manual":"georef",before:{province:report.province,district:report.district,locality:report.locality},after:zone})}});
    return {id,success:true,report:updated};
  });
}
export async function POST(request:Request) {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return error("Solo el superadministrador puede corregir jurisdicciones.",403);
  const body = await request.json().catch(()=>null);
  if (!body) return error("Solicitud inválida.",400);
  try {
    if (body.action==="assign") {
      if (!validId(body.id) || body.confirmed!==true || typeof body.zone?.province!=="string" || typeof body.zone?.district!=="string" || (body.zone.locality!==null && typeof body.zone.locality!=="string")) return error("Confirmá una jurisdicción válida.",400);
      const result = await repair(body.id,actor,body.zone);
      return NextResponse.json(result,{headers,status:result.success?200:409});
    }
    if (body.action==="recover") {
      if (!Array.isArray(body.ids) || body.ids.length<1 || body.ids.length>5 || !body.ids.every(validId)) return error("Seleccioná de uno a cinco reportes.",400);
      const results = [];
      // Small bounded batches; no historic push or reactivation.
      for (const id of [...new Set<number>(body.ids)]) {
        try { results.push(await repair(id,actor)); } catch { results.push({id,success:false,error:"No se confirmó el cambio. Actualizá y reintentá."}); }
      }
      return NextResponse.json({success:true,results},{headers});
    }
    return error("Operación inválida.",400);
  } catch (e) {
    console.error("Error al recuperar jurisdicción:",e instanceof Error?e.name:"Error");
    return error("No se confirmó el cambio. Actualizá el panel.",500);
  }
}
