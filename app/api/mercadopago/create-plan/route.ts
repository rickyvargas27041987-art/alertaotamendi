import { NextResponse } from "next/server";
import { getMonitorActor } from "@/lib/monitorAuth";

// Retirar el plan de prueba fijo: un GET no debe crear contratos externos.
export async function GET() {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  return NextResponse.json({ success: false, error: "El antiguo plan de prueba fue retirado. Generá enlaces desde Centros y licencias." }, { status: 410 });
}
