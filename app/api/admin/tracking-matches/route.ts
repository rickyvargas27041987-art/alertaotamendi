import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { audit, canManageCenter, canOperateReport, getMonitorActor, type MonitorActor } from "@/lib/monitorAuth";

import type { Prisma } from "@prisma/client";
import { isCrossJurisdiction, zoneIncludes } from "@/lib/trackingNational.mjs";
import { processTrackingQueue } from "@/lib/trackingMatcher";
export const maxDuration = 60;
const headers = { "Cache-Control": "private, no-store" };

function canUseMatches(actor: MonitorActor) {
  return actor.role !== "INSTITUTIONAL" && canManageCenter(actor);
}

function actorOwnsTarget(
  actor: MonitorActor,
  target: { province: string | null; district: string | null; locality: string | null }
) {
  if (actor.role === "ADMIN") return true;
  if (!target.province || !target.district) return false;

  return actor.zones.some(zone=>zoneIncludes(zone,target));
}

export async function GET(request: Request) {
  try {
    const actor = await getMonitorActor();
    if (!actor) {
      return NextResponse.json({ success: false, error: "No autorizado." }, { status: 401 });
    }
    if (!canUseMatches(actor)) {
      return NextResponse.json(
        { success: false, error: "Tu perfil no tiene acceso a coincidencias." },
        { status: 403 }
      );
    }

    const url = new URL(request.url);
    const status = url.searchParams.get("status") || "pendiente";
    if (!["avisos","pendiente","confirmada","descartada","todos"].includes(status)) return NextResponse.json({success:false,error:"Estado inválido."},{status:400,headers});
    const targets = await prisma.trackingTarget.findMany({where:{active:true},select:{id:true,type:true,title:true,imageUrl:true,province:true,district:true,locality:true}});
    const targetMap = new Map(targets.map(t=>[t.id,t]));
    const ownerIds = targets.filter(t=>actorOwnsTarget(actor,t)).map(t=>t.id);
    // Both participants see a routed hint, not an unrestricted query of national reports.
    const zones: Prisma.TrackingMatchWhereInput[] = actor.zones.map(z=>({
      reportProvince:{equals:z.province,mode:"insensitive"},reportDistrict:{equals:z.district,mode:"insensitive"},
      ...(z.locality?{reportLocality:{equals:z.locality,mode:"insensitive"}}:{}),
    }));
    const scope: Prisma.TrackingMatchWhereInput = {trackingTargetId:{in:targets.map(t=>t.id)},...(actor.role==="ADMIN"?{}:{OR:[{trackingTargetId:{in:ownerIds}},...zones]})};
    // The durable nationwide queue advances while any monitoring console is open.
    after(async()=>{try{await processTrackingQueue();}catch{console.error("[TRACKING] Cola temporalmente no disponible.");}});
    const summary=url.searchParams.get("summary")==="1";
    const page=Math.min(10000,Math.max(1,Math.floor(Number(url.searchParams.get("page"))||1)));
    const unreadScope: Prisma.TrackingMatchWhereInput = {AND:[scope,{OR:[
      {trackingTargetId:{in:ownerIds},originSeenAt:null},
      ...(actor.role==="ADMIN"?[{reportSeenAt:null}]:zones.map(z=>({...z,reportSeenAt:null}))),
    ]}]};
    const where: Prisma.TrackingMatchWhereInput = summary||status==="avisos" ? unreadScope : {...scope,...(status==="todos"?{}:{status})};
    const matches = await prisma.trackingMatch.findMany({
      where,
      orderBy:[{createdAt:"desc"},{id:"desc"}],
      select:{id:true,trackingTargetId:true,reportId:true,confidence:true,reason:true,status:true,reportImageUrl:true,reportCategory:true,reportProvince:true,reportDistrict:true,reportLocality:true,createdAt:true,originSeenAt:true,reportSeenAt:true},
      ...(summary?{}:{skip:(page-1)*100,take:100}),
    });
    const ids=[...new Set(matches.map(m=>m.reportId))];
    const reports=await prisma.report.findMany({where:{id:{in:ids}},select:{id:true,category:true,province:true,district:true,locality:true,status:true}});
    const reportMap=new Map(reports.map(r=>[r.id,r]));
    const visible=matches.flatMap(match=>{
      const target=targetMap.get(match.trackingTargetId), report=reportMap.get(match.reportId);
      if(!target||!report||report.status==="descartada")return [];
      const ownsTarget=actorOwnsTarget(actor,target), ownsReport=canOperateReport(actor,report);
      if(!ownsTarget&&!ownsReport)return [];
      const cross=isCrossJurisdiction(target,report);
      const unreadOrigin=ownsTarget&&!match.originSeenAt, unreadDestination=ownsReport&&!match.reportSeenAt;
      const unread=unreadOrigin||unreadDestination;
      if((summary||status==="avisos")&&!unread)return [];
      // Outside the operator's own scope, expose only case reference and coarse zone.
      const targetInfo=ownsTarget?target:{id:target.id,type:target.type,title:"Seguimiento #"+target.id,imageUrl:null,province:target.province,district:target.district,locality:target.locality};
      return [{id:match.id,trackingTargetId:match.trackingTargetId,reportId:match.reportId,confidence:match.confidence,status:match.status,createdAt:match.createdAt,
        reportCategory:report.category,reportProvince:report.province,reportDistrict:report.district,reportLocality:report.locality,
        reportImageUrl:ownsReport?match.reportImageUrl:null,reason:ownsReport&&ownsTarget?match.reason:"Posible coincidencia interjurisdiccional. Coordinar con el centro autorizado para verificar la evidencia.",
        target:targetInfo,outsideJurisdiction:cross,unread,unreadOrigin,unreadDestination,canReview:ownsTarget,canSeeReportImage:ownsReport,canSeeTargetImage:ownsTarget,
        routing:ownsTarget&&ownsReport?"both":ownsTarget?"origin":"destination",
      }];
    });
    if(summary)return NextResponse.json({success:true,pending:visible.length,cross:visible.filter(m=>m.outsideJurisdiction).length,latestId:visible[0]?.id??null},{headers});
    const total=await prisma.trackingMatch.count({where});
    return NextResponse.json({success:true,matches:visible,total,page},{headers});
  } catch (error) {
    console.error("Error cargando coincidencias:", error);
    return NextResponse.json(
      { success: false, error: "No se pudieron cargar las coincidencias." },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const actor = await getMonitorActor();
    if (!actor) {
      return NextResponse.json({ success: false, error: "No autorizado." }, { status: 401 });
    }
    if (!canUseMatches(actor)) {
      return NextResponse.json(
        { success: false, error: "Tu perfil no puede revisar coincidencias." },
        { status: 403 }
      );
    }

    const body = await request.json();
    const id = Number(body.id);
    const status = String(body.status ?? "");
    const acknowledging = body.action === "ack";

    if (!Number.isInteger(id) || id <= 0 || (!acknowledging && !["confirmada", "descartada", "pendiente"].includes(status))) {
      return NextResponse.json(
        { success: false, error: "Datos de revisión inválidos." },
        { status: 400 }
      );
    }

    const match = await prisma.trackingMatch.findUnique({ where: { id } });
    if (!match) {
      return NextResponse.json({ success: false, error: "Coincidencia no encontrada." }, { status: 404 });
    }

    const target = await prisma.trackingTarget.findUnique({
      where: { id: match.trackingTargetId },
    });

    if (acknowledging && target && target.active) {
      const report = await prisma.report.findUnique({where:{id:match.reportId},select:{category:true,province:true,district:true,locality:true}});
      const ownsTarget=actorOwnsTarget(actor,target), ownsReport=!!report&&canOperateReport(actor,report);
      const side=body.side;
      if((side!=="origin"&&side!=="destination")||(side==="origin"&&!ownsTarget)||(side==="destination"&&!ownsReport))return NextResponse.json({success:false,error:"No autorizado para confirmar esa recepción."},{status:403,headers});
      await prisma.trackingMatch.update({where:{id},data:side==="origin"?{originSeenAt:match.originSeenAt??new Date()}:{reportSeenAt:match.reportSeenAt??new Date()}});
      await audit(actor,"TRACKING_NOTICE_SEEN","Aviso de coincidencia #"+id+" · "+side);
      return NextResponse.json({success:true},{headers});
    }
    if (!target || !target.active || !actorOwnsTarget(actor, target)) {
      return NextResponse.json(
        { success: false, error: "No tenés autorización para revisar esta coincidencia." },
        { status: 403 }
      );
    }

    const updated = await prisma.trackingMatch.update({
      where: { id },
      data: {
        status,
        reviewedById: actor.id,
        reviewedByName: actor.name,
        reviewedAt: status === "pendiente" ? null : new Date(),
      },
    });

    await audit(
      actor,
      status === "confirmada" ? "TRACKING_MATCH_CONFIRMED" : status === "descartada" ? "TRACKING_MATCH_DISCARDED" : "TRACKING_MATCH_REOPENED",
      `Coincidencia #${id} · seguimiento #${target.id} · reporte #${match.reportId}`,
      match.reportId
    );

    return NextResponse.json({ success: true, match: { id: updated.id, status: updated.status } }, { headers });
  } catch (error) {
    console.error("Error revisando coincidencia:", error);
    return NextResponse.json(
      { success: false, error: "No se pudo actualizar la coincidencia." },
      { status: 500 }
    );
  }
}
