import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { citizenAccess, citizenDenied, privateHeaders } from "@/lib/citizenAuth";
import { installationHistoryKey } from "@/lib/citizenHistoryOwner.mjs";
import { consumeRateLimit } from "@/lib/rateLimit";
import { reportIdentity, quotaResponse } from "@/lib/citizenReportQuotaServer";

const select = { id: true, category: true, status: true, createdAt: true } as const;
export async function POST(request: Request) {
  try {
    if (!await consumeRateLimit(request,"citizen-history",40,600)) return NextResponse.json({success:false,message:"Esperá unos minutos."},{status:429,headers:privateHeaders});
    const access = await citizenAccess();
    if (!access.decision.allowed) return citizenDenied(access);
    const body = await request.json().catch(() => ({}));
    const ids: number[] = Array.isArray(body.ids)
      ? [...new Set<number>(body.ids.map(Number).filter((id: number) => Number.isInteger(id) && id > 0))].slice(-100)
      : [];
    const identity = reportIdentity(request, body.installationId);
    const historyKey = installationHistoryKey(body.installationId,process.env.RATE_LIMIT_SECRET || process.env.ADMIN_SESSION_SECRET);
    // Previous versions stored only local IDs, without a verified ownership
    // record. They remain status-only on that device; never attach them to a
    // verified account or return data from another registered account.
    const [owned, device, legacy] = await Promise.all([
      access.account ? prisma.report.findMany({
        where: { citizenOwner: { citizenId: access.account.id } },
        orderBy: { createdAt: "desc" }, select, take: 100,
      }) : [],
      historyKey ? prisma.report.findMany({
        where: { citizenOwner: { citizenId: null, installationKey: historyKey } },
        orderBy: { createdAt: "desc" }, select, take: 100,
      }) : [],
      ids.length ? prisma.report.findMany({
        where: { id: { in: ids }, citizenOwner: null },
        orderBy: { createdAt: "desc" }, select,
      }) : [],
    ]);
    const reports = [...new Map([...owned, ...device, ...legacy].map(r => [r.id,r])).values()]
      .sort((a,b) => b.createdAt.getTime() - a.createdAt.getTime());
    return quotaResponse({ success: true, reports, signedIn: Boolean(access.account), accountReportIds: owned.map(r => r.id) }, { status: 200 }, identity);
  } catch {
    return NextResponse.json({ success: false, message: "No se pudieron cargar tus reportes." }, { status: 500, headers: privateHeaders });
  }
}
