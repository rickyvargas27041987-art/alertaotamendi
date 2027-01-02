import { NextResponse } from "next/server";
import { livePreventivePattern } from "@/lib/monitorAnalytics.mjs";
import { prisma } from "@/lib/prisma";

export async function GET() {
  try {
    const alerts = await prisma.personPatternAlert.findMany({
      where: {
        status: { in: ["pendiente", "en_revision"] },
        reportCount: { gte: 3 },
        lastReportAt: { gte: new Date(Date.now() - 30 * 60000), lte: new Date() },
        centerLatitude: { not: null },
        centerLongitude: { not: null },
      },
      select: {
        id: true,
        category: true,
        reportCount: true,
        reportIds: true,
        status: true,
        lastReportAt: true,
        centerLatitude: true,
        centerLongitude: true,
        radiusKm: true,
        createdAt: true,
        updatedAt: true,
      },
      orderBy: { updatedAt: "desc" },
      take: 30,
    });

    const ids = [...new Set(alerts.flatMap(alert => alert.reportIds))];
    const reports = await prisma.report.findMany({where: {id:{in:ids}, reviewOnly:false, status:{in:["pendiente","en_analisis","verificada"]}, createdAt:{gte:new Date(Date.now()-30*60000),lte:new Date()}}, select:{id:true}});
    const active = new Set(reports.map(report => report.id));
    const visible = alerts.filter(alert => livePreventivePattern(alert) &&
      [...new Set(alert.reportIds)].filter(id => active.has(id)).length >= 3
    ).map(({reportIds, ...alert}) => ({
      ...alert, reportCount: [...new Set(reportIds)].filter(id=>active.has(id)).length,
      centerLatitude: Math.round(alert.centerLatitude! * 1000) / 1000,
      centerLongitude: Math.round(alert.centerLongitude! * 1000) / 1000,
    }));
    return NextResponse.json({ success: true, alerts: visible }, {headers:{"Cache-Control":"no-store"}});
  } catch (error) {
    console.error("Error cargando alertas preventivas públicas:", error);
    return NextResponse.json(
      { success: false, message: "No se pudieron cargar las alertas preventivas." },
      { status: 500 }
    );
  }
}
