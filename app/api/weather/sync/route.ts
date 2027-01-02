import { after, NextResponse } from "next/server";
import { getMonitorActor } from "@/lib/monitorAuth";
import { syncWeatherAlerts } from "@/lib/weatherAlerts";
import { pruneCitizenSessions } from "@/lib/citizenAuth";
import { pruneReportQuota } from "@/lib/citizenReportQuotaServer";
import { processTrackingQueue } from "@/lib/trackingMatcher";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/* =========================================================
   AUTORIZACIÓN
========================================================= */

async function isAuthorized(request: Request) {
     const authorization =
    request.headers.get("authorization");

  const cronSecret =
    process.env.CRON_SECRET?.trim();

  if (
    cronSecret &&
    authorization === `Bearer ${cronSecret}`
  ) {
    return true;
  }
  /*
   * Permite llamadas internas del propio sistema.
   */
  const internalSecret =
    request.headers.get(
      "x-alerta-internal-secret"
    );

  if (
    process.env.ADMIN_SESSION_SECRET &&
    internalSecret ===
      process.env.ADMIN_SESSION_SECRET
  ) {
    return true;
  }

  /*
   * También permite ejecutar manualmente la
   * sincronización a un administrador autenticado.
   */
  const actor =
    await getMonitorActor();

  return actor?.role === "ADMIN";
}

/* =========================================================
   EJECUTAR SINCRONIZACIÓN
========================================================= */

async function runSync(
  request: Request
) {
  try {
    const authorized =
      await isAuthorized(request);

    if (!authorized) {
      return NextResponse.json(
        {
          success: false,
          error: "No autorizado.",
        },
        {
          status: 401,
        }
      );
    }

    after(async()=>{try{await processTrackingQueue();}catch{console.error("[TRACKING] Cola temporalmente no disponible.");}});
    after(async () => { try { await pruneReportQuota(); } catch { console.error("[QUOTA] Limpieza temporalmente no disponible."); } });
    after(async () => { try { await pruneCitizenSessions(); } catch { console.error("[CUENTA] Limpieza temporalmente no disponible."); } });
    const result =
      await syncWeatherAlerts();

    return NextResponse.json(
      {
        success: true,
        weather: result,
      },
      {
        status: 200,
      }
    );
  } catch (error) {
    console.error(
      "[WEATHER] Error sincronizando alertas:",
      error
    );

    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Error sincronizando alertas meteorológicas.",
      },
      {
        status: 500,
      }
    );
  }
}

/* =========================================================
   GET
   Permite prueba manual desde navegador estando como ADMIN.
========================================================= */

export async function GET(
  request: Request
) {
  return runSync(request);
}

/* =========================================================
   POST
   Se utilizará después para ejecución automática.
========================================================= */

export async function POST(
  request: Request
) {
  return runSync(request);
}
