import { NextResponse } from "next/server";
import { getMonitorActor } from "@/lib/monitorAuth";

// Los contratos históricos conservan sus notificaciones, pero los nuevos cobros
// se gestionan exclusivamente a nivel de centro para evitar facturar operadores.
export async function POST() {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  return NextResponse.json({ success: false, error: "Los nuevos contratos se generan desde Centros y licencias, no desde usuarios individuales." }, { status: 410 });
}
