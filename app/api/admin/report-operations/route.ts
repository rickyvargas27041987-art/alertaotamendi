import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canOperateReport, canOverrideAssignments, getMonitorActor } from "@/lib/monitorAuth";

export async function GET(request: Request) {
  const actor = await getMonitorActor();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 401 });

  const reportId = Number(new URL(request.url).searchParams.get("reportId"));
  if (!Number.isInteger(reportId) || reportId <= 0) {
    return NextResponse.json({ success: false, error: "Reporte inválido." }, { status: 400 });
  }

  const report = await prisma.report.findUnique({
    where: { id: reportId },
    include: { assignedTo: { select: { id: true, name: true, username: true } } },
  });
  if (!report) return NextResponse.json({ success: false, error: "Reporte no encontrado." }, { status: 404 });
  if (!canOperateReport(actor, report)) {
    return NextResponse.json({ success: false, error: "Sin permiso para esta jurisdicción." }, { status: 403 });
  }

  const logs = await prisma.auditLog.findMany({
    where: { reportId },
    orderBy: { createdAt: "asc" },
    take: 100,
    select: { id: true, actorName: true, action: true, details: true, createdAt: true },
  });

  return NextResponse.json({
    success: true,
    assignment: report.assignedTo
      ? { ...report.assignedTo, assignedAt: report.assignedAt }
      : null,
    timeline: [
      { id: `created-${report.id}`, actorName: "Sistema", action: "REPORT_CREATED", details: "Alerta recibida", createdAt: report.createdAt },
      ...logs,
    ],
  });
}

export async function PATCH(request: Request) {
  const actor = await getMonitorActor();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const reportId = Number(body.reportId);
  const action = String(body.action || "");
  if (!Number.isInteger(reportId) || reportId <= 0 || !["claim", "release", "acknowledge"].includes(action)) {
    return NextResponse.json({ success: false, error: "Operación inválida." }, { status: 400 });
  }

  const report = await prisma.report.findUnique({ where: { id: reportId } });
  if (!report) return NextResponse.json({ success: false, error: "Reporte no encontrado." }, { status: 404 });
  if (!canOperateReport(actor, report)) {
    return NextResponse.json({ success: false, error: "Sin permiso para esta jurisdicción." }, { status: 403 });
  }

  if (action === "claim" && (report.status === "resuelta" || report.status === "descartada")) {
    return NextResponse.json({ success: false, error: "La alerta está cerrada." }, { status: 409 });
  }
  if (action !== "acknowledge" && report.assignedToId && report.assignedToId !== actor.id && !canOverrideAssignments(actor)) {
    return NextResponse.json({ success: false, error: "Otro operador tiene asignada esta alerta." }, { status: 409 });
  }
  if (action === "claim" && actor.id === null) {
    return NextResponse.json({ success: false, error: "Usá una cuenta individual de operador para tomar alertas." }, { status: 400 });
  }
  if (action === "acknowledge" && report.acknowledgedAt) {
    return NextResponse.json({ success: true, report });
  }
  const now = new Date();
  try {
    const updated = await prisma.$transaction(async tx => {
      const changed = await tx.report.updateMany({
        where: { id: reportId, updatedAt: report.updatedAt, assignedToId: report.assignedToId, acknowledgedAt: report.acknowledgedAt, status: report.status },
        data: action === "claim" ? {
          assignedToId: actor.id,
          assignedAt: now,
          acknowledgedAt: report.acknowledgedAt ?? now,
          status: report.status === "pendiente" ? "en_analisis" : report.status,
        } : action === "release" ? { assignedToId: null, assignedAt: null } : { acknowledgedAt: now },
      });
      if (changed.count !== 1) return null;
      await tx.auditLog.create({ data: {
        userId: actor.id, actorName: actor.name, actorUsername: actor.username, reportId,
        action: action === "claim" ? "REPORT_CLAIMED" : action === "release" ? "REPORT_RELEASED" : "REPORT_ACKNOWLEDGED",
        details: action === "claim" ? "Alerta tomada" : action === "release" ? "Alerta liberada" : "Alerta revisada",
      } });
      return tx.report.findUnique({ where: { id: reportId }, include: { assignedTo: { select: { id: true, name: true, username: true } } } });
    });
    if (!updated) return NextResponse.json({ success: false, error: "La alerta cambió en otra terminal. Actualizá e intentá nuevamente." }, { status: 409 });
    return NextResponse.json({ success: true, report: updated });
  } catch (error) {
    console.error("Error registrando operación:", error);
    return NextResponse.json({ success: false, error: "No se guardó la operación. Intentá nuevamente." }, { status: 500 });
  }
}
