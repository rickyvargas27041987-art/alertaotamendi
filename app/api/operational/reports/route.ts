import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  configZones, getOperationalSession, operationalReportWhere, operationalAudit, type ServiceType,
} from "@/lib/operationalAccess";
import { loadMobileReports, MOBILE_ACTIONS, updateMobileIntervention, type MobileAction } from "@/lib/operationalInterventions";

export async function GET() {
  const session = await getOperationalSession();
  if (!session) return NextResponse.json({ success: false, error: "Acceso vencido o no autorizado." }, { status: 401 });
  const reports = await loadMobileReports(session.config, session.serviceType as ServiceType,
    session.config.organization?.id, session.config.organization?.networkId);
  await prisma.operationalSession.update({ where: { id: session.id }, data: { lastAccessAt: new Date() } });
  return NextResponse.json({ success: true, reports, zones: configZones(session.config) });
}

export async function POST(request: Request) {
  const session = await getOperationalSession();
  if (!session) return NextResponse.json({ success: false, error: "Acceso vencido o no autorizado." }, { status: 401 });
  const body = await request.json().catch(() => ({}));
  const reportId = Number(body.reportId);
  const action = String(body.action || "");
  const validActions = ["view", "navigate", ...MOBILE_ACTIONS];
  if (!Number.isInteger(reportId) || reportId <= 0 || !validActions.includes(action)) {
    return NextResponse.json({ success: false, error: "Operación inválida." }, { status: 400 });
  }
  const report = await prisma.report.findFirst({
    where: { id: reportId, ...operationalReportWhere(session.config, session.serviceType as ServiceType) },
  });
  if (!report) return NextResponse.json({ success: false, error: "Alerta cerrada o fuera del servicio y jurisdicción autorizados." }, { status: 403 });

  if (MOBILE_ACTIONS.includes(action as MobileAction)) {
    const state = await updateMobileIntervention({ report, organization: session.config.organization,
      officerName: session.officerName, agency: session.agency, serviceType: session.serviceType, action: action as MobileAction });
    if (!state) return NextResponse.json({ success: false, error: "La intervención cambió de estado o ya no está disponible. Actualizá las alertas." }, { status: 409 });
    await operationalAudit(session.configId, session.officerName, `OPERATIONAL_STATUS_${action.toUpperCase()}`, {
      sessionId: session.id, reportId, details: `${session.agency} · ${session.serviceType} · ${action}`,
    });
    return NextResponse.json({ success: true, state });
  }
  await operationalAudit(session.configId, session.officerName,
    action === "navigate" ? "OPERATIONAL_NAVIGATION_OPENED" : "OPERATIONAL_REPORT_OPENED",
    { sessionId: session.id, reportId });
  return NextResponse.json({ success: true });
}
