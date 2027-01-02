import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { operationalReportWhere, type ServiceType } from "@/lib/operationalAccess";
import { syncOperationalIncidentFromReport } from "@/lib/operationalIncidentBridge";

export const MOBILE_ACTIONS = ["received", "en_route", "on_scene", "finished"] as const;
export type MobileAction = (typeof MOBILE_ACTIONS)[number];
const ORG_TARGETS: Record<MobileAction, string> = {
  received: "RECEIVED", en_route: "EN_ROUTE", on_scene: "ON_SCENE", finished: "FINISHED",
};
const ORG_ORDER = ["RECOMMENDED", "REQUESTED", "RECEIVED", "DISPATCHED", "EN_ROUTE", "ON_SCENE", "FINISHED"];
const LEGACY_ORDER = ["pending", ...MOBILE_ACTIONS];

export function mobileState(status: string) {
  const s = status.toLowerCase();
  if (["recommended", "requested"].includes(s)) return "pending";
  if (s === "dispatched") return "en_route";
  if (s === "pending" || MOBILE_ACTIONS.includes(s as MobileAction)) return s;
  return "unavailable";
}

export function priorStatuses(action: MobileAction, organization: boolean) {
  const order = organization ? ORG_ORDER : LEGACY_ORDER;
  const target = organization ? ORG_TARGETS[action] : action;
  return order.slice(0, order.indexOf(target));
}

function timestamp(action: MobileAction, now: Date) {
  switch (action) {
    case "received": return {};
    case "en_route": return { enRouteAt: now };
    case "on_scene": return { onSceneAt: now };
    case "finished": return { finishedAt: now };
  }
}

type ReportConfig = Parameters<typeof operationalReportWhere>[0];
export async function loadMobileReports(config: ReportConfig, service: ServiceType, organizationId?: number | null, networkId?: number | null) {
  const reports = await prisma.report.findMany({
    where: operationalReportWhere(config, service),
    orderBy: { createdAt: "desc" },
    take: 100,
    select: {
      id: true, category: true, description: true, status: true,
      latitude: true, longitude: true, imageUrl: true, videoUrl: true, audioUrl: true,
      createdAt: true, province: true, district: true, locality: true, aiPriority: true, aiSummary: true,
    },
  });
  if (!reports.length) return [];
  const ids = reports.map(report => report.id);
  if (organizationId) {
    const states = await prisma.operationalIncidentResponse.findMany({
      where: { organizationId, incident: { networkId: networkId ?? -1, reportId: { in: ids } } },
      include: { incident: { select: { reportId: true } }, organization: { select: { name: true } } },
    });
    const byReport = new Map(states.map(state => [state.incident.reportId, {
      id: state.id, status: mobileState(state.status), officerName: state.responsibleName || "Personal operativo",
      agency: state.organization.name, receivedAt: state.receivedAt, enRouteAt: state.enRouteAt,
      onSceneAt: state.onSceneAt, finishedAt: state.finishedAt, updatedAt: state.updatedAt,
    }]));
    return reports.map(report => ({ ...report, operationalState: byReport.get(report.id) ?? null }));
  }
  // Compatibility only for previously issued general center codes.
  const states = await prisma.operationalResponseState.findMany({ where: { reportId: { in: ids }, serviceType: service } });
  const byReport = new Map(states.map(state => [state.reportId, state]));
  return reports.map(report => ({ ...report, operationalState: byReport.get(report.id) ?? null }));
}

export async function updateMobileIntervention(input: {
  report: Prisma.ReportGetPayload<Record<string, never>>;
  organization?: { id: number; name: string; networkId: number } | null;
  officerName: string; agency: string; serviceType: string; action: MobileAction;
}) {
  const { report, organization, officerName, agency, serviceType, action } = input;
  const now = new Date();
  if (organization) {
    // Reuse the real network incident rather than a state shared by all agencies of a service.
    const incident = await prisma.operationalIncident.findFirst({
      where: { reportId: report.id, networkId: organization.networkId },
    }) ?? await syncOperationalIncidentFromReport(report);
    if (!incident || incident.networkId !== organization.networkId ||
        ["RESOLVED", "DISCARDED", "CANCELLED"].includes(incident.status)) return null;
    return prisma.$transaction(async tx => {
      const key = { incidentId: incident.id, organizationId: organization.id };
      const target = ORG_TARGETS[action];
      // Create once if absent; conditional update prevents a stale device rolling a status backwards.
      await tx.operationalIncidentResponse.upsert({
        where: { incidentId_organizationId: key },
        create: { ...key, status: "REQUESTED", routingMode: "AUTO", requestReason: "Alerta recibida por acceso móvil" },
        update: {},
      });
      const moved = await tx.operationalIncidentResponse.updateMany({
        where: { ...key, status: { in: priorStatuses(action, true) } },
        data: { status: target, responsibleName: officerName, ...timestamp(action, now) },
      });
      if (moved.count) {
        await tx.operationalIncidentResponse.updateMany({
          where: { ...key, receivedAt: null }, data: { receivedAt: now },
        });
        await tx.operationalIncidentEvent.create({ data: {
          incidentId: incident.id, organizationId: organization.id, actorName: officerName,
          actorRole: "MOBILE", type: target === "RECEIVED" ? "RESPONSE_RECEIVED" : target === "FINISHED" ? "RESPONSE_FINISHED" : target,
          message: `${organization.name} · ${target}`, metadata: { reportId: report.id, source: "MOBILE" },
        } });
      }
      const state = await tx.operationalIncidentResponse.findUniqueOrThrow({ where: { incidentId_organizationId: key } });
      if (state.status !== target) return null;
      return { id: state.id, status: mobileState(state.status), officerName: state.responsibleName || officerName,
        agency: organization.name, receivedAt: state.receivedAt, enRouteAt: state.enRouteAt,
        onSceneAt: state.onSceneAt, finishedAt: state.finishedAt, updatedAt: state.updatedAt };
    });
  }
  return prisma.$transaction(async tx => {
    const key = { reportId: report.id, serviceType };
    await tx.operationalResponseState.upsert({
      where: { reportId_serviceType: key },
      create: { ...key, status: "pending", officerName, agency }, update: {},
    });
    const moved = await tx.operationalResponseState.updateMany({
      where: { ...key, status: { in: priorStatuses(action, false) } },
      data: { status: action, officerName, agency, ...timestamp(action, now) },
    });
    if (moved.count) await tx.operationalResponseState.updateMany({ where: { ...key, receivedAt: null }, data: { receivedAt: now } });
    const state = await tx.operationalResponseState.findUniqueOrThrow({ where: { reportId_serviceType: key } });
    return state.status === action ? state : null;
  });
}
