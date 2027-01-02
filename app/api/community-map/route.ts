import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { ACTIVE_STATUSES, PREVENTIVE_STATUSES, PUBLIC_REPORT_CATEGORIES, COMMUNITY_MINUTES, approximatePosition, latitudeBounds, longitudeBounds, publicMarker } from "@/lib/communityMap.mjs";

const headers = { "Cache-Control": "private, no-store" };

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const origin = approximatePosition(body?.latitude, body?.longitude);
  if (!origin) return NextResponse.json({ success: false }, { status: 400, headers });
  const now = Date.now();
  const time = { gte: new Date(now - COMMUNITY_MINUTES * 60_000), lte: new Date(now) };
  const latitude = latitudeBounds(origin);
  const longitude = longitudeBounds(origin);
  try {
    const [reports, patterns] = await Promise.all([
      prisma.report.findMany({
        where: { reviewOnly: false, category: { in: PUBLIC_REPORT_CATEGORIES }, status: { in: ACTIVE_STATUSES }, createdAt: time, latitude, longitude: longitude ?? { not: null } },
        select: { id: true, category: true, status: true, createdAt: true, latitude: true, longitude: true },
        orderBy: { createdAt: "desc" }, take: 501,
      }),
      prisma.personPatternAlert.findMany({
        where: { status: { in: PREVENTIVE_STATUSES }, reportCount: { gte: 3 }, lastReportAt: time, centerLatitude: latitude, centerLongitude: longitude ?? { not: null } },
        select: { id: true, status: true, reportCount: true, reportIds: true, lastReportAt: true, centerLatitude: true, centerLongitude: true },
        orderBy: { lastReportAt: "desc" }, take: 101,
      }),
    ]);
    const ids = [...new Set(patterns.flatMap(pattern=>pattern.reportIds))];
    const activeReports = await prisma.report.findMany({where:{id:{in:ids},reviewOnly:false,status:{in:ACTIVE_STATUSES},createdAt:time},select:{id:true}});
    const active = new Set(activeReports.map(report=>report.id));
    const validPatterns = patterns.filter(pattern=>[...new Set(pattern.reportIds)].filter(id=>active.has(id)).length>=3);
    const markers = [...reports.slice(0, 500).map(r => publicMarker(r, origin, now)),
      ...validPatterns.slice(0, 100).map(r => publicMarker(r, origin, now, true))].filter(Boolean);
    return NextResponse.json({ success: true, markers, limited: reports.length > 500 || patterns.length > 100 }, { headers });
  } catch (error) {
    console.error("Error cargando mapa comunitario:", error);
    return NextResponse.json({ success: false }, { status: 500, headers });
  }
}
