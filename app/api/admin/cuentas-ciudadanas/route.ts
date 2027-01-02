import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { getMonitorActor } from "@/lib/monitorAuth";
import { ACCESS_MODES } from "@/lib/citizenAccountPolicy.mjs";
import { privateHeaders } from "@/lib/citizenAuth";
function json(body: object, status = 200) { return NextResponse.json(body, { status, headers: privateHeaders }); }

export async function GET(request: Request) {
  try {
    const actor = await getMonitorActor();
    if (actor?.role !== "ADMIN") return json({ success: false, error: "No autorizado." }, 403);
    const params = new URL(request.url).searchParams;
    const q = (params.get("q") || "").trim().slice(0, 254);
    const page = Math.max(1, Math.min(10000, Math.floor(Number(params.get("page")) || 1)));
    const where = q ? { email: { contains: q, mode: "insensitive" as const } } : {};
    const [config, accounts, total, active, filtered] = await Promise.all([
      prisma.citizenAccessConfig.findUnique({ where: { id: 1 } }),
      prisma.citizenAccount.findMany({ where, orderBy: [{createdAt:"desc"},{id:"asc"}], skip:(page-1)*50, take:50,
        select:{ id:true,email:true,active:true,createdAt:true,verifiedAt:true,lastLoginAt:true,suspendedAt:true,_count:{select:{reports:true,tips:true}} } }),
      prisma.citizenAccount.count(), prisma.citizenAccount.count({where:{active:true}}), prisma.citizenAccount.count({where}),
    ]);
    return json({ success:true, mode:config?.mode ?? "OFF", accounts, total, active, filtered, page });
  } catch { return json({ success:false,error:"No se pudieron consultar las cuentas." }, 503); }
}

export async function PATCH(request: Request) {
  try {
    const actor = await getMonitorActor();
    if (actor?.role !== "ADMIN") return json({ success:false,error:"No autorizado." },403);
    const body = await request.json().catch(() => null);
    if (body?.action === "mode" && ACCESS_MODES.includes(body.mode)) {
      const result = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended('citizen-access-policy', 0))`;
        const current = await tx.citizenAccessConfig.findUnique({where:{id:1}});
        // Do not permit enforcing login before a verified account has actually logged in.
        if (body.mode === "REQUIRED" && !await tx.citizenAccount.count({where:{active:true,lastLoginAt:{not:null}}})) return false;
        await tx.citizenAccessConfig.upsert({where:{id:1},create:{id:1,mode:body.mode},update:{mode:body.mode}});
        await tx.auditLog.create({data:{userId:actor.id,actorName:actor.name,actorUsername:actor.username,action:"CITIZEN_ACCESS_MODE",details:(current?.mode ?? "OFF")+" -> "+body.mode}});
        return true;
      });
      return result ? json({success:true}) : json({success:false,error:"Primero probá con una cuenta verificada activa."},409);
    }
    if (body?.action === "active" && typeof body.active === "boolean" && typeof body.id === "string" && /^[0-9a-f-]{36}$/i.test(body.id)) {
      const result = await prisma.$transaction(async tx => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"citizen-account:"+body.id}, 0))`;
        const account = await tx.citizenAccount.findUnique({where:{id:body.id},select:{active:true}});
        if (!account) return false;
        await tx.citizenAccount.update({where:{id:body.id},data:{active:body.active,suspendedAt:body.active?null:new Date()}});
        // Invalidate all sessions upon suspension. Restoration needs fresh OTP.
        if (!body.active) await tx.citizenSession.deleteMany({where:{citizenId:body.id}});
        await tx.auditLog.create({data:{userId:actor.id,actorName:actor.name,actorUsername:actor.username,action:body.active?"CITIZEN_REACTIVATED":"CITIZEN_SUSPENDED",details:"Cuenta "+body.id}});
        return true;
      });
      return result ? json({success:true}) : json({success:false,error:"Cuenta no encontrada."},404);
    }
    return json({success:false,error:"Operación inválida."},400);
  } catch { return json({success:false,error:"No se pudo guardar el cambio."},503); }
}
