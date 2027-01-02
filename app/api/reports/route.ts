import { after, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { PET_CATEGORY, petValidation, normalizeContact, photoPath } from "@/lib/petReport.mjs";
import { evaluatePetMatches } from "@/lib/petMatching";
import { prisma } from "@/lib/prisma";
import { canOperateReport, canViewReport, getMonitorActor } from "@/lib/monitorAuth";
import { notifyOperationalResponders, notifyPreventivePolice } from "@/lib/operationalNotifications";
import { calcularDistanciaKm,sendWebPush,} from "@/lib/webPush";
import { sendFcmNotification } from "@/lib/fcm";
import { validReportCoordinates, canonicalJurisdiction } from "@/lib/reportJurisdiction.mjs";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";
import { ownedMediaPath } from "@/lib/reportMediaRetention.mjs";
import { resolveJurisdiction } from "@/lib/jurisdiction";
import { consumeRateLimit } from "@/lib/rateLimit";
import { evaluateTrackingMatches } from "@/lib/trackingMatcher";
import { syncOperationalIncidentFromReport } from "@/lib/operationalIncidentBridge";

import { reportIdentity, quotaResponse, previewReportQuota, lockReportQuota } from "@/lib/citizenReportQuotaServer";

import { citizenAccess, citizenDenied, lockCitizenWrite } from "@/lib/citizenAuth";
import { newGuestHistoryKey } from "@/lib/citizenHistoryOwner.mjs";
import { citizenQuotaKey } from "@/lib/citizenAccountPolicy.mjs";

export const maxDuration = 60;

/* =========================================================
   CONFIGURACIÓN
========================================================= */

const VALID_CATEGORIES = [
  "Delito / Robo",
  "Persona sospechosa",
  "Vehículo sospechoso",
  "Accidente",
  "Incendio",
  "Emergencia",
  "Defensa Civil",
  PET_CATEGORY,
] as const;

type ValidCategory =
  (typeof VALID_CATEGORIES)[number];

function validMediaUrl(value: string | null) {
  if (!value) return true;
  try {
    const media = new URL(value);
    const supabase = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL || "https://invalid.local");
    return media.protocol === "https:" &&
      media.host === supabase.host &&
      media.pathname.startsWith("/storage/v1/object/public/alertas/") && !media.search && !media.hash && !media.pathname.includes("%");
  } catch {
    return false;
  }
}

const PUSH_RADIUS_KM = 5;

const CRITICAL_CATEGORIES =
  new Set<string>([
    "Delito / Robo",
    "Emergencia",
  ]);

const HIGH_CATEGORIES =
  new Set<string>([
    "Accidente",
    "Incendio",
  ]);

const VALID_STATUSES = [
  "pendiente",
  "en_analisis",
  "verificada",
  "resuelta",
  "descartada",
] as const;

/* =========================================================
   ADMIN
========================================================= */

/* =========================================================
   PRIVACIDAD MAPA PÚBLICO
========================================================= */

function roundPublicCoordinate(
  value: number | null
) {
  if (value === null) {
    return null;
  }

  /*
   * Aproximamos las coordenadas públicas.
   * El administrador conserva la ubicación exacta.
   */
  return Math.round(value * 1000) / 1000;
}

function roundInstitutionalCoordinate(value: number | null) {
  if (value === null) return null;

  // La vista civil agrupa puntos en una grilla de aproximadamente 2 km.
  // De esta forma la coordenada original nunca sale del servidor.
  return Math.round(value * 50) / 50;
}

/* =========================================================
   PRIORIDAD PUSH
========================================================= */

function getPushPriority(
  category: string
): "critical" | "high" | "normal" {
  if (
    CRITICAL_CATEGORIES.has(category)
  ) {
    return "critical";
  }

  if (
    HIGH_CATEGORIES.has(category)
  ) {
    return "high";
  }

  return "normal";
}

/* =========================================================
   TÍTULO PUSH
========================================================= */

function displayCategory(category: string) {
  return category === "Delito / Robo" ? "Hurto / Robo / Disturbio" : category;
}


function getPushTitle(
  category: string,
  priority:
    | "critical"
    | "high"
    | "normal"
) {
  const categoryLabel =
    displayCategory(category);

  if (priority === "critical") {
    return `🚨 Alerta OTAM · ${categoryLabel}`;
  }

  if (priority === "high") {
    return `⚠️ Alerta OTAM · ${categoryLabel}`;
  }

  if (
    category ===
    "Persona sospechosa"
  ) {
    return "👤 Alerta OTAM · Aviso cercano";
  }

  if (
    category ===
    "Vehículo sospechoso"
  ) {
    return "🚗 Alerta OTAM · Aviso cercano";
  }

  return "📍 Alerta OTAM · Aviso cercano";
}

/* =========================================================
   NOTIFICAR DISPOSITIVOS CERCANOS
========================================================= */

async function notifyNearbyReport(
  report: {
    id: number;
    category: string;
    latitude: number | null;
    longitude: number | null;
  }
) {
  if (
    report.latitude === null ||
    report.longitude === null
  ) {
    console.warn(
      `Reporte #${report.id} sin ubicación. No se envían notificaciones.`
    );

    return;
  }

  try {
    /*
     * Buscamos solamente dispositivos
     * que tienen las alertas activadas.
     */
    const [subscriptions, fcmDevices] = await Promise.all([
      prisma.pushSubscription.findMany({ where: { enabled: true } }),
      prisma.fcmDevice.findMany({ where: { enabled: true } }),
    ]);

    console.log(
      `[PUSH] Reporte #${report.id}: ${subscriptions.length} suscripciones activas.`
    );

    if (subscriptions.length === 0 && fcmDevices.length === 0) {
      console.log(
        `[PUSH] No hay dispositivos suscriptos.`
      );

      return;
    }

    /*
     * Calculamos distancia real mediante
     * la fórmula Haversine.
     */ 
    const nearby =
      subscriptions
        .map(
          (subscription) => {
            const distance =
              calcularDistanciaKm(
                subscription.latitude,
                subscription.longitude,
                report.latitude!,
                report.longitude!
              );

            return {
              subscription,
              distance,
            };
          }
        )
        .filter(
          ({ distance }) =>
            Number.isFinite(
              distance
            ) &&
            distance <=
              PUSH_RADIUS_KM
        );

    console.log(
      `[PUSH] ${nearby.length} de ${subscriptions.length} dispositivos están dentro de ${PUSH_RADIUS_KM} km.`
    );

    const nearbyFcm = fcmDevices
      .map((device) => ({
        device,
        distance: calcularDistanciaKm(
          device.latitude,
          device.longitude,
          report.latitude!,
          report.longitude!
        ),
      }))
      .filter(({ distance }) => Number.isFinite(distance) && distance <= PUSH_RADIUS_KM);

    if (nearby.length === 0 && nearbyFcm.length === 0) {
      return;
    }

    const priority =
      getPushPriority(
        report.category
      );

    const title =
      getPushTitle(
        report.category,
        priority
      );

    /*
     * Enviamos una notificación
     * independiente a cada dispositivo.
     *
     * Cada envío tiene su propio try/catch,
     * por lo que una suscripción rota
     * no interrumpe las demás.
     */
    const results =
      await Promise.all(
        nearby.map(
          async ({
            subscription,
            distance,
          }) => {
            try {
              const result =
                await sendWebPush(
                  {
                    endpoint:
                      subscription.endpoint,

                    p256dh:
                      subscription.p256dh,

                    auth:
                      subscription.auth,
                  },

                  {
                    title,

                    body:
                      `${displayCategory(report.category)} reportado a aproximadamente ${distance.toFixed(
                        1
                      )} km de tu ubicación.`,

                    url: "/mapa",

                    tag:
                      `report-${report.id}`,

                    reportId:
                      report.id,

                    priority,
                  }
                );

              /*
               * 404 y 410:
               * la suscripción ya no existe
               * en el proveedor Push.
               */
              if (
                result.status ===
                  404 ||
                result.status ===
                  410
              ) {
                console.warn(
                  `[PUSH] Suscripción ${subscription.id} vencida (${result.status}). Se desactiva.`
                );

                await prisma
                  .pushSubscription
                  .update({
                    where: {
                      id:
                        subscription.id,
                    },

                    data: {
                      enabled:
                        false,
                    },
                  });

                return {
                  ok: false,
                  expired: true,
                  status:
                    result.status,
                };
              }

              /*
               * Cualquier otro rechazo
               * queda visible en Vercel Logs.
               */
              if (!result.ok) {
                console.error(
                  `[PUSH] ERROR suscripción ${subscription.id}: status=${result.status}`,
                  result.text
                );

                return {
                  ok: false,
                  expired: false,
                  status:
                    result.status,
                };
              }

              console.log(
                `[PUSH] OK → dispositivo ${subscription.id} (${distance.toFixed(
                  1
                )} km). Status ${result.status}.`
              );

              return {
                ok: true,
                expired: false,
                status:
                  result.status,
              };
            } catch (
              error
            ) {
              /*
               * Este catch es MUY importante.
               *
               * También captura errores
               * producidos antes de contactar
               * al proveedor Web Push,
               * por ejemplo configuración VAPID.
               */
              console.error(
                `[PUSH] EXCEPCIÓN dispositivo ${subscription.id}:`,
                error
              );

              return {
                ok: false,
                expired: false,
                status: 500,
              };
            }
          }
        )
      );

    const fcmResults = await Promise.all(
      nearbyFcm.map(async ({ device, distance }) => {
        try {
          const result = await sendFcmNotification(device.token, {
            title,
            body: `${displayCategory(report.category)} reportado a aproximadamente ${distance.toFixed(1)} km de tu ubicación.`,
            url: "/mapa",
            tag: `report-${report.id}`,
            reportId: report.id,
            priority,
            showWhenBackground:
              priority === "critical" ||
              priority === "high",
          });
          if (result.invalidToken) {
            await prisma.fcmDevice.update({ where: { id: device.id }, data: { enabled: false } });
          }
          return result;
        } catch (error) {
          console.error(`[FCM] Excepción dispositivo ${device.id}:`, error);
          return { ok: false, invalidToken: false, configured: true, status: 500 };
        }
      })
    );

    const success =
      results.filter(
        (result) => result.ok
      ).length;

    const expired =
      results.filter(
        (result) =>
          result.expired
      ).length;

    const failed =
      results.length -
      success -
      expired;

    console.log(
      `[PUSH] Resultado reporte #${report.id}: web ${success} enviados, ${failed} fallidos, ${expired} vencidos; Android ${fcmResults.filter((item) => item.ok).length}/${fcmResults.length}.`
    );
  } catch (error) {
    console.error(
      `[PUSH] Error general notificando reporte #${report.id}:`,
      error
    );
  }
}

/* =========================================================
   ALERTA PREVENTIVA AGRUPADA
   Persona/Vehículo sospechoso: 3 reportes distintos
========================================================= */

const PREVENTIVE_WINDOW_MINUTES = 30;
const PREVENTIVE_MAX_RADIUS_KM = 1;

function normalizeWords(text: string) {
  const stop = new Set(["para","pero","como","con","sin","una","uno","unos","unas","que","del","las","los","por","muy","esta","este","ese","esa","sobre","persona","sospechosa","vehiculo","vehículo"]);
  return new Set(
    text.toLocaleLowerCase("es-AR").normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9ñ ]/g, " ").split(/\s+/)
      .filter((word) => word.length >= 4 && !stop.has(word))
  );
}

function sharedDetailCount(a: string, b: string) {
  const aw = normalizeWords(a);
  const bw = normalizeWords(b);
  let count = 0;
  aw.forEach((word) => { if (bw.has(word)) count += 1; });
  return count;
}

async function sendPreventivePush(alert: {
  id: number;
  category: string;
  reportCount: number;
  centerLatitude: number | null;
  centerLongitude: number | null;
}, escalation = false) {
  if (alert.centerLatitude === null || alert.centerLongitude === null) {
    return { web: { targeted: 0, sent: 0, failed: 0, expired: 0 }, fcm: { targeted: 0, sent: 0, failed: 0, expired: 0 } };
  }

  const [subscriptions, fcmDevices] = await Promise.all([
    prisma.pushSubscription.findMany({ where: { enabled: true } }),
    prisma.fcmDevice.findMany({ where: { enabled: true } }),
  ]);

  const nearby = subscriptions.filter((subscription) =>
    calcularDistanciaKm(subscription.latitude, subscription.longitude, alert.centerLatitude!, alert.centerLongitude!) <= PUSH_RADIUS_KM
  );
  const nearbyFcm = fcmDevices.filter((device) =>
    calcularDistanciaKm(device.latitude, device.longitude, alert.centerLatitude!, alert.centerLongitude!) <= PUSH_RADIUS_KM
  );

  const title = escalation
    ? "⚠️ Alerta OTAM · Actualización preventiva"
    : "⚠️ Alerta OTAM · Aviso preventivo";
  const body = escalation
    ? `La alerta preventiva aumentó a ${alert.reportCount} reportes coincidentes en el sector. Mantenga precaución y utilice los servicios oficiales ante una emergencia.`
    : "Se recibieron varios reportes coincidentes sobre una situación sospechosa en el sector. Mantenga precaución y utilice los servicios oficiales ante una emergencia.";
  const tag = escalation ? `preventive-${alert.id}-6` : `preventive-${alert.id}`;

  // Las preventivas se consideran avisos importantes: prioridad alta para
  // Web Push y FCM/Android, con vibración y sonido a través del canal nativo.
  const webResults = await Promise.all(nearby.map(async (subscription) => {
    try {
      const result = await sendWebPush(
        { endpoint: subscription.endpoint, p256dh: subscription.p256dh, auth: subscription.auth },
        { title, body, url: "/mapa", tag, priority: "high" }
      );
      if (result.status === 404 || result.status === 410) {
        await prisma.pushSubscription.update({ where: { id: subscription.id }, data: { enabled: false } });
        return { ok: false, expired: true };
      }
      return { ok: result.ok, expired: false };
    } catch (error) {
      console.error(`[PUSH] Error en alerta preventiva #${alert.id}:`, error);
      return { ok: false, expired: false };
    }
  }));

  const fcmResults = await Promise.all(nearbyFcm.map(async (device) => {
    try {
      const result = await sendFcmNotification(device.token, {
        title,
        body,
        url: "/mapa",
        tag,
        priority: "high",
        showWhenBackground: true,
      });
      if (result.invalidToken) {
        await prisma.fcmDevice.update({ where: { id: device.id }, data: { enabled: false } });
      }
      return { ok: result.ok, expired: result.invalidToken };
    } catch (error) {
      console.error(`[FCM] Error en alerta preventiva #${alert.id}:`, error);
      return { ok: false, expired: false };
    }
  }));

  const metrics = {
    web: {
      targeted: nearby.length,
      sent: webResults.filter((item) => item.ok).length,
      failed: webResults.filter((item) => !item.ok).length,
      expired: webResults.filter((item) => item.expired).length,
    },
    fcm: {
      targeted: nearbyFcm.length,
      sent: fcmResults.filter((item) => item.ok).length,
      failed: fcmResults.filter((item) => !item.ok).length,
      expired: fcmResults.filter((item) => item.expired).length,
    },
  };

  console.log(`[PREVENTIVE PUSH] #${alert.id}${escalation ? " ESCALADA" : ""}`, metrics);
  return metrics;
}

async function evaluateSuspiciousPattern(report: {
  id: number; category: string; description: string; latitude: number | null; longitude: number | null; createdAt: Date;
  province?: string | null; district?: string | null; locality?: string | null;
}) {
  if (!validReportCoordinates(report)) return;
  const result = await prisma.$transaction(async tx => {
    // Serializa la agrupación de una misma categoría, incluso entre instancias.
    // Las llamadas a push se hacen fuera de la transacción.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"otam-preventive:" + report.category}, 0))`;
    const current = await tx.report.findUnique({where:{id:report.id},select:{status:true,reviewOnly:true}});
    if (!current || current.reviewOnly || !["pendiente","en_analisis","verificada"].includes(current.status)) return null;
    const now = Date.now();
    if (report.createdAt.getTime() > now || now - report.createdAt.getTime() >= PREVENTIVE_WINDOW_MINUTES * 60000) return null;
    const since = new Date(now - PREVENTIVE_WINDOW_MINUTES * 60 * 1000);
    const candidates = await tx.report.findMany({
      where: {
        id: { not: report.id }, category: report.category, reviewOnly: false,
        status: {in:["pendiente","en_analisis","verificada"]},
        createdAt: { gte: since, lte: new Date() },
        latitude: {gte:report.latitude! - 0.01, lte:report.latitude! + 0.01},
        longitude: {gte:report.longitude! - 0.025, lte:report.longitude! + 0.025},
      },
      orderBy: { createdAt: "desc" },
    });
    const related = candidates.filter(candidate => {
      if (!validReportCoordinates(candidate) || Math.abs(candidate.createdAt.getTime()-report.createdAt.getTime()) > PREVENTIVE_WINDOW_MINUTES*60000) return false;
      const distance = calcularDistanciaKm(report.latitude!, report.longitude!, candidate.latitude!, candidate.longitude!);
      if (!Number.isFinite(distance) || distance > PREVENTIVE_MAX_RADIUS_KM) return false;
      return distance <= 0.35 || sharedDetailCount(report.description, candidate.description) >= 2;
    });
    const group = [report, ...related].slice(0, 12);
    if (group.length < 3) return null;
    const reportIds = [...new Set(group.map(item => item.id))];
    const centerLatitude = group.reduce((sum,item)=>sum+item.latitude!,0)/group.length;
    const centerLongitude = group.reduce((sum,item)=>sum+item.longitude!,0)/group.length;
    const farthestKm = Math.max(...group.map(item=>calcularDistanciaKm(centerLatitude,centerLongitude,item.latitude!,item.longitude!)));
    const radiusKm = Math.max(0.15, Math.min(1.5, farthestKm+0.12));
    const lastReportAt = new Date(Math.max(...group.map(item=>item.createdAt.getTime())));
    const existing = await tx.personPatternAlert.findFirst({
      where:{category:report.category,status:{in:["pendiente","en_revision"]},lastReportAt:{gte:since},reportIds:{hasSome:reportIds}},
      orderBy:{lastReportAt:"desc"},
    });
    const data = {triggerReportId:report.id, reportIds, reportCount:reportIds.length,
      centerLatitude,centerLongitude,radiusKm,timeWindowMinutes:PREVENTIVE_WINDOW_MINUTES,
      summary:`Se detectaron ${reportIds.length} reportes coincidentes de ${report.category} en el sector.`,lastReportAt};
    if (existing && existing.lastReportAt > lastReportAt) return null;
    if (existing) {
      // No ampliar el radio con IDs descartados ni de ventanas anteriores.
      // Conservar el motivo de entrega previo para evitar repetir la escalada.
      const wasEscalated = existing.reportCount >= 6 || existing.reason?.includes("Escalada enviada") || existing.reason?.includes("Escalada reservada");
      const crossed = !wasEscalated && reportIds.length >= 6;
      const reason = (existing.reason || "Coincidencia por proximidad geográfica y/o detalles compartidos.") + (crossed ? " Escalada reservada." : "");
      const preventiveAlert = await tx.personPatternAlert.update({where:{id:existing.id},data:{...data,reason}});
      return {preventiveAlert,isNew:false,crossedEscalationThreshold:crossed};
    }
    const preventiveAlert = await tx.personPatternAlert.create({data:{...data,category:report.category,status:"pendiente",
      reason:"Coincidencia por proximidad geográfica y/o detalles compartidos entre reportes."+(reportIds.length>=6?" Escalada reservada.":"")}});
    return {preventiveAlert,isNew:true,crossedEscalationThreshold:false};
  });
  if (!result) return;
  const {preventiveAlert,isNew,crossedEscalationThreshold} = result;

  // Primer aviso al nacer (3 coincidencias) y una única actualización reforzada
  // cuando el mismo patrón crece y alcanza 6 coincidencias.
  const shouldSendInitial = isNew && !preventiveAlert.notificationSentAt;
  const shouldSendEscalation = !isNew && crossedEscalationThreshold;

  if (shouldSendInitial || shouldSendEscalation) {
    const metrics = await sendPreventivePush(preventiveAlert, shouldSendEscalation);
    await notifyPreventivePolice({
      id: report.id,
      category: report.category,
      description: preventiveAlert.summary,
      province: report.province ?? null,
      district: report.district ?? null,
      locality: report.locality ?? null,
    });

    const deliverySummary = `Último aviso: FCM ${metrics.fcm.sent}/${metrics.fcm.targeted} enviados · Web ${metrics.web.sent}/${metrics.web.targeted} enviados · fallidos ${metrics.fcm.failed + metrics.web.failed}.`;
    console.log("[PREVENTIVE]", deliverySummary);
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"otam-preventive:" + report.category}, 0))`;
      const current = await tx.personPatternAlert.findUnique({where:{id:preventiveAlert.id}});
      if (!current) return;
      const reason = (current.reason || "").replace(/Último aviso: FCM[^.]*\./g, "").trim();
      await tx.personPatternAlert.update({where:{id:preventiveAlert.id},data:{notificationSentAt:new Date(),reason:reason+" "+deliverySummary}});
    });
  }
}

/* =========================================================
   GET
   ADMIN: información completa
   PÚBLICO: información protegida
========================================================= */

export async function GET(request: Request) {
  try {
    /*
     * ADMINISTRADOR
     */
    const params = new URL(request.url).searchParams;
    if (params.get("quota") === "1") {
      const identity = reportIdentity(request, request.headers.get("x-otam-installation"));
      const category = params.get("category") || "";
      const access = await citizenAccess();
      if (!access.decision.allowed) return citizenDenied(access);
      const quota = await previewReportQuota(citizenQuotaKey(access.account?.id, identity.id), category);
      return quotaResponse({ success: true, ...quota }, { status: 200 }, identity);
    }
    const monitor = new URL(request.url).searchParams.get("monitor") === "1";
    const actor = await getMonitorActor(monitor);
    if (!actor && monitor) {
      return NextResponse.json({ success: false, message: "Sesión de monitoreo vencida." }, { status: 401 });
    }
    if (actor) {
      const allReports =
        await prisma.report.findMany(
          {
            orderBy: {
              createdAt: "desc",
            },
            include: {
              assignedTo: { select: { id: true, name: true, username: true } },
            },
          }
        );

      // Un operador solamente recibe reportes pertenecientes a sus zonas.
      // El administrador conserva la visión nacional.
      const reports = actor.role === "ADMIN"
        ? allReports
        : allReports.filter((report) => canViewReport(actor, report));

      if (actor.role === "INSTITUTIONAL") {
        const institutionalReports = reports.map((report) => ({
          id: report.id,
          category: report.category,
          status: report.status,
          latitude: roundInstitutionalCoordinate(report.latitude),
          longitude: roundInstitutionalCoordinate(report.longitude),
          createdAt: report.createdAt,
          updatedAt: report.updatedAt,
          acknowledgedAt: report.acknowledgedAt,
          resolvedAt: report.resolvedAt,
          province: report.province,
          district: report.district,
          locality: report.locality,
          aiPriority: report.aiPriority,
          reviewOnly: report.reviewOnly,
          aiCategory: report.aiCategory,
          institutionalView: true,
        }));
        return NextResponse.json({ success: true, total: institutionalReports.length, reports: institutionalReports });
      }

      const pendingCleanup = actor.role==="ADMIN" ? new Set((await prisma.reportMediaCleanup.findMany({where:{status:"pending"},select:{reportId:true},distinct:["reportId"]})).map(job=>job.reportId)) : null;
      return NextResponse.json(
        {
          success: true,
          total: reports.length,
          reports: pendingCleanup ? reports.map(report=>({...report,mediaCleanupPending:pendingCleanup.has(report.id)})) : reports,
        }
      );
    }

    /*
     * PÚBLICO
     *
     * No enviamos descripción,
     * fotografías, video ni audio.
     */
    const reports =
      await prisma.report.findMany(
        {
          where: {
            createdAt: { gte: new Date(Date.now() - 2 * 60 * 60 * 1000) },
            category: { not: PET_CATEGORY },
            status: { notIn: ["resuelta", "descartada"] },
            reviewOnly: false,
          },
          orderBy: {
            createdAt: "desc",
          },

          select: {
            id: true,
            category: true,
            status: true,
            latitude: true,
            longitude: true,
            createdAt: true,
          },

          take: 500,
        }
      );

    const publicReports =
      reports.map(
        (report) => ({
          ...report,

          latitude:
            roundPublicCoordinate(
              report.latitude
            ),

          longitude:
            roundPublicCoordinate(
              report.longitude
            ),
        })
      );

    return NextResponse.json({
      success: true,
      total:
        publicReports.length,
      reports:
        publicReports,
    });
  } catch (error) {
    console.error(
      "Error al obtener reportes:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          "Error al obtener los reportes.",
      },
      {
        status: 500,
      }
    );
  }
}

/* =========================================================
   POST
   CREAR NUEVA ALERTA
========================================================= */

export async function POST(
  request: Request
) {
  try {
    if (!(await consumeRateLimit(request, "public-report", 8, 10 * 60))) {
      return NextResponse.json(
        { success: false, message: "Se enviaron demasiadas alertas desde este dispositivo. Esperá unos minutos o llamá al 911 si existe peligro inmediato." },
        { status: 429, headers: { "Retry-After": "600" } }
      );
    }
    const initialAccess = await citizenAccess();
    if (!initialAccess.decision.allowed) return citizenDenied(initialAccess);
    const body =
      await request.json();

    const category =
      typeof body.category ===
      "string"
        ? body.category.trim()
        : "";

    const description =
      typeof body.description ===
      "string"
        ? body.description.trim()
        : "";

    const latitude =
      body.latitude === null ||
      body.latitude ===
        undefined
        ? null
        : Number(
            body.latitude
          );

    const longitude =
      body.longitude === null ||
      body.longitude ===
        undefined
        ? null
        : Number(
            body.longitude
          );

    const imageUrl =
      typeof body.imageUrl ===
        "string" &&
      body.imageUrl.trim()
        ? body.imageUrl.trim()
        : null;

    const videoUrl =
      typeof body.videoUrl ===
        "string" &&
      body.videoUrl.trim()
        ? body.videoUrl.trim()
        : null;

    const audioUrl =
      typeof body.audioUrl ===
        "string" &&
      body.audioUrl.trim()
        ? body.audioUrl.trim()
        : null;

    if (![imageUrl, videoUrl, audioUrl].every(validMediaUrl)) {
      return NextResponse.json(
        { success: false, message: "Uno de los archivos adjuntos no pertenece al almacenamiento autorizado." },
        { status: 400 }
      );
    }

    /* -----------------------------------------------------
       VALIDACIÓN CATEGORÍA
    ----------------------------------------------------- */

    if (
      !VALID_CATEGORIES.includes(
        category as ValidCategory
      )
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "Categoría inválida.",
        },
        {
          status: 400,
        }
      );
    }

    /* -----------------------------------------------------
       VALIDACIÓN DESCRIPCIÓN
    ----------------------------------------------------- */

    if (
      description.length < 3 ||
      description.length >
        1000
    ) {
      return NextResponse.json(
        {
          success: false,
          message:
            "La descripción debe tener entre 3 y 1000 caracteres.",
        },
        {
          status: 400,
        }
      );
    }

    const isPet = category === PET_CATEGORY;
    const phone = isPet ? normalizeContact(body.petPhone) : null;
    if (isPet) {
      const problem = petValidation(body.petKind, description, body.petPhone, Boolean(imageUrl));
      if (problem) return NextResponse.json({ success: false, message: problem }, { status: 400 });
      const storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
      const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
      const path = photoPath(imageUrl, storageUrl);
      if (!path) return NextResponse.json({ success: false, message: "Adjuntá una foto válida de la mascota." }, { status: 400 });
      if (!storageUrl || !serviceKey) return NextResponse.json({ success: false, message: "No se pudo verificar la foto. Reintentá." }, { status: 503 });
      const storage = createClient(storageUrl, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const { data, error } = await storage.storage.from("alertas").info(path);
      if (error || !data || !/^image\/(jpeg|png|webp|heic|heif)$/i.test(data.contentType ?? "") || !data.size || data.size > 10 * 1024 * 1024) {
        return NextResponse.json({ success: false, message: "La foto no se pudo verificar. Volvé a seleccionarla." }, { status: 400 });
      }
    }

    /* -----------------------------------------------------
       VALIDACIÓN UBICACIÓN
    ----------------------------------------------------- */

    if (
      latitude === null ||
      longitude === null ||
      !Number.isFinite(
        latitude
      ) ||
      !Number.isFinite(
        longitude
      ) ||
      latitude < -90 ||
      latitude > 90 ||
      longitude < -180 ||
      longitude > 180
    ) {
      return NextResponse.json(
        {
          success: false,

          message:
            "Necesitamos una ubicación válida para enviar la alerta.",
        },
        {
          status: 400,
        }
      );
    }

    /* -----------------------------------------------------
       GUARDAR REPORTE
    ----------------------------------------------------- */

    // A retired signed-upload path can never be reused by a new report.
    // Acquire short per-object locks only for attachments, never during storage I/O.
    const mediaPaths = [...new Set([imageUrl,videoUrl,audioUrl].map(url=>ownedMediaPath(url,process.env.NEXT_PUBLIC_SUPABASE_URL)).filter((path):path is string=>Boolean(path)))].sort();
    const identity = reportIdentity(request, body.installationId);
    const result = await prisma.$transaction(async tx => {
      for (const path of mediaPaths) await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${path}, 0))`;
      if (mediaPaths.length && await tx.reportMediaCleanup.count({where:{path:{in:mediaPaths}}})) return { kind: "media" } as const;
      const access = await lockCitizenWrite(tx);
      if (!access.decision.allowed) return { kind: "access", access } as const;
      if (initialAccess.account && initialAccess.account.id !== access.account?.id) return { kind: "sessionChanged" } as const;
      const quota = await lockReportQuota(tx, citizenQuotaKey(access.account?.id, identity.id), category);
      if (!quota.allowed) return { kind: "quota", message: quota.message } as const;
      const report = await tx.report.create(
        {
          data: {
            category,
            reviewOnly: quota.reviewOnly,
            description: isPet ? (body.petKind === "lost" ? "[Perdida] " : "[Encontrada] ") + description : description,
            ...(isPet ? { petReport: { create: { kind: body.petKind, phone: phone! } } } : {}),

            status:
              "pendiente",

            latitude,
            longitude,

            imageUrl,
            videoUrl,
            audioUrl,
            province: null,
            district: null,
            locality: null,
          },
        }
      );
      await tx.citizenReportOwner.create({ data: {
        reportId: report.id,
        citizenId: access.account?.id ?? null,
        installationKey: access.account ? null : newGuestHistoryKey(body.installationId, process.env.RATE_LIMIT_SECRET || process.env.ADMIN_SESSION_SECRET),
      } });
      return { kind: "report", report } as const;
    });
    if (result.kind === "sessionChanged") return NextResponse.json({ success:false, message:"Tu sesión cambió. Volvé a ingresar antes de enviar." }, {status:409});
    if (result.kind === "access") return citizenDenied(result.access);
    if (result.kind === "quota") return quotaResponse({ success: false, message: result.message }, { status: 429 }, identity);
    if (result.kind === "media") return NextResponse.json({success:false,message:"Un archivo ya fue retirado. Volvé a adjuntarlo antes de enviar."},{status:400});

    const newReport = result.report;
    console.log(
      `[REPORT] Nueva alerta #${newReport.id} · ${newReport.category}`
    );

    const origin = new URL(request.url).origin;

    // La respuesta al vecino no espera geocodificación, IA ni notificaciones.
    // Next/Vercel mantiene viva la tarea para completar el procesamiento posterior.
    after(async () => {
      try {
        let jurisdiction = await resolveJurisdiction(latitude, longitude);
        if (!jurisdiction.province || !jurisdiction.district) {
          await new Promise((resolve) => setTimeout(resolve, 750));
          jurisdiction = await resolveJurisdiction(latitude, longitude);
        }
        const confirmed = canonicalJurisdiction(jurisdiction,localidadesArgentina) ?? (jurisdiction.province && jurisdiction.district ? jurisdiction : null);
        // Never overwrite a jurisdiction recovered by a national administrator
        // while the initial background geocoding was still running.
        if (confirmed) await prisma.report.updateMany({
          where: { id: newReport.id, province: null, district: null, locality: null },
          data: confirmed,
        });
        const enrichedReport = await prisma.report.findUniqueOrThrow({ where: { id: newReport.id } });

        if (enrichedReport.reviewOnly) return; // Solo revisión del centro.
        if (isPet) { await evaluatePetMatches(newReport.id); return; }
        const tasks: Promise<unknown>[] = [];
        tasks.push(
        syncOperationalIncidentFromReport(enrichedReport)
           );
        const internalSecret = process.env.ADMIN_SESSION_SECRET;
        if (internalSecret && process.env.OPENAI_API_KEY) {
          tasks.push(
            fetch(`${origin}/api/ai/analyze-report`, {
              method: "POST",
              headers: {
                "Content-Type": "application/json",
                "x-alerta-internal-secret": internalSecret,
              },
              body: JSON.stringify({ reportId: newReport.id }),
              cache: "no-store",
              signal: AbortSignal.timeout(45_000),
            }).then(async (response) => {
              if (!response.ok) {
                console.error(`[AI AUTO] Reporte #${newReport.id}:`, (await response.text()).slice(0, 800));
              }
            })
          );
        }

        if (enrichedReport.category === "Persona sospechosa" || enrichedReport.category === "Vehículo sospechoso") {
          tasks.push(evaluateSuspiciousPattern(enrichedReport));
        } else {
          tasks.push(notifyNearbyReport(enrichedReport));
        }
        tasks.push(evaluateTrackingMatches(enrichedReport));
        tasks.push(notifyOperationalResponders(enrichedReport));
        await Promise.allSettled(tasks);
      } catch (error) {
        console.error(`[REPORT] Falló el procesamiento posterior de #${newReport.id}:`, error);
      }
    });

    return quotaResponse(
      {
        success: true,
        reviewOnly: newReport.reviewOnly,
        message: newReport.reviewOnly ? "Urgencia recibida para revisión del centro, sin avisos automáticos." : "Alerta recibida correctamente.",

        report: {
          id:
            newReport.id,

          category:
            newReport.category,

          status:
            newReport.status,

          createdAt:
            newReport.createdAt,
        },
      },
      { status: 201 }, identity
    );
  } catch (error) {
    console.error(
      "Error al guardar alerta:",
      error
    );

    return NextResponse.json(
      {
        success: false,

        message:
          "Error al guardar la alerta.",
      },
      {
        status: 500,
      }
    );
  }
}

/* =========================================================
   PATCH
   CAMBIAR ESTADO DE REPORTE
========================================================= */

export async function PATCH(
  request: Request
) {
  try {
    const actor = await getMonitorActor();
    if (!actor) {
      return NextResponse.json(
        {
          success: false,
          message:
            "No autorizado.",
        },
        {
          status: 401,
        }
      );
    }

    const body =
      await request.json();

    const id =
      Number(body.id);

    const status =
      typeof body.status ===
      "string"
        ? body.status
        : "";

    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      !VALID_STATUSES.includes(
        status as
          (typeof VALID_STATUSES)[number]
      )
    ) {
      return NextResponse.json(
        {
          success: false,

          message:
            "ID o estado inválido.",
        },
        {
          status: 400,
        }
      );
    }

    const currentReport = await prisma.report.findUnique({
      where: { id },
      select: { id: true, category: true, province: true, district: true, locality: true, status: true, acknowledgedAt: true, updatedAt: true },
    });
    if (!currentReport) return NextResponse.json({ success: false, message: "Reporte no encontrado." }, { status: 404 });
    if (!canOperateReport(actor, currentReport)) {
      return NextResponse.json({ success: false, message: "No tenés autorización para modificar reportes de esta jurisdicción." }, { status: 403 });
    }

    const updatedReport = await prisma.$transaction(async tx => {
      const changed = await tx.report.updateMany({
        where: { id, updatedAt: currentReport.updatedAt, status: currentReport.status, acknowledgedAt: currentReport.acknowledgedAt },
        data: {
          status,
          acknowledgedAt: !currentReport.acknowledgedAt && status !== "pendiente" ? new Date() : undefined,
          resolvedAt: ["resuelta", "descartada"].includes(status) ? new Date() : status === "pendiente" ? null : undefined,
        },
      });
      if (changed.count !== 1) return null;
      await tx.auditLog.create({ data: { userId: actor.id, actorName: actor.name, actorUsername: actor.username, reportId: id,
        action: "REPORT_STATUS_CHANGED", details: `${currentReport.status} -> ${status}` } });
      return tx.report.findUnique({ where: { id }, include: { assignedTo: { select: { id: true, name: true, username: true } } } });
    });
    if (!updatedReport) return NextResponse.json({ success: false, message: "La alerta cambió en otra terminal. Actualizá e intentá nuevamente." }, { status: 409 });
        try {
      await syncOperationalIncidentFromReport(updatedReport);
    } catch (error) {
      console.error(
        `[RED OPERATIVA] No se pudo sincronizar el incidente del reporte #${id}:`,
        error
      );
    }


    return NextResponse.json(
      {
        success: true,

        message:
          "Estado actualizado correctamente.",

        report:
          updatedReport,
      }
    );
  } catch (error) {
    console.error(
      "Error al actualizar estado:",
      error
    );

    return NextResponse.json(
      {
        success: false,

        message:
          "Error al actualizar el estado.",
      },
      {
        status: 500,
      }
    );
  }
}
