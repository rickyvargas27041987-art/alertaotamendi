import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { canOperateReport, getMonitorActor, audit, type MonitorActor } from "@/lib/monitorAuth";
import { evaluatePetMatches } from "@/lib/petMatching";
import { PET_CATEGORY } from "@/lib/petReport.mjs";
import type { Prisma } from "@prisma/client";

const headers = { "Cache-Control": "private, no-store" };
const reportSelect = { id: true, category: true, description: true, status: true, imageUrl: true, province: true, district: true, locality: true, createdAt: true } as const;
const petSelect = { reportId: true, kind: true, phone: true, lastScanAt: true, report: { select: reportSelect } } as const;
function authorized(actor: MonitorActor | null): actor is MonitorActor {
  return !!actor && actor.role !== "INSTITUTIONAL" && (actor.role === "ADMIN" || actor.organizationType === "MUNICIPAL");
}
function scope(actor: MonitorActor): Prisma.ReportWhereInput {
  const category = PET_CATEGORY;
  if (actor.role === "ADMIN") return { category };
  return { category, OR: actor.zones.map(z => ({ province: { equals: z.province, mode: "insensitive" }, district: { equals: z.district, mode: "insensitive" }, ...(z.locality ? { locality: { equals: z.locality, mode: "insensitive" } } : {}) })) };
}
function json(data: object, status = 200) { return NextResponse.json(data, { status, headers }); }

export async function GET(request: Request) {
  const actor = await getMonitorActor();
  if (!authorized(actor)) return json({ success: false, error: "Sin permiso para consultar mascotas." }, 403);
  try {
    const query = new URL(request.url).searchParams;
    if (query.get("summary") === "1") {
      const report = { ...scope(actor), status: { in: ["pendiente", "en_analisis", "verificada"] } };
      const pending = await prisma.petMatch.count({ where: { status: "pendiente", lost: { report }, found: { report } } });
      return json({ success: true, pending });
    }
    const page = Math.floor(Math.max(1, Math.min(10000, Number(query.get("page")) || 1)));
    const matchStatus = query.get("matchStatus") === "reviewed" ? { in: ["confirmada", "descartada"] } : "pendiente";
    const reportId = Number(query.get("reporte"));
    const status = query.get("status") === "closed" ? { in: ["resuelta", "descartada"] } : { in: ["pendiente", "en_analisis", "verificada"] };
    const where: Prisma.PetReportWhereInput = { report: { ...scope(actor), status } };
    const [pets, count, matches, focus] = await Promise.all([
      prisma.petReport.findMany({ where, select: petSelect, orderBy: { report: { createdAt: "desc" } }, skip: (Math.floor(page)-1)*12, take: 12 }),
      prisma.petReport.count({ where }),
      prisma.petMatch.findMany({ where: { status: matchStatus, lost: { report: { ...scope(actor), ...(matchStatus === "pendiente" ? { status: { in: ["pendiente", "en_analisis", "verificada"] } } : {}) } }, found: { report: { ...scope(actor), ...(matchStatus === "pendiente" ? { status: { in: ["pendiente", "en_analisis", "verificada"] } } : {}) } } }, select: { id: true, confidence: true, reason: true, method: true, status: true, lost: { select: petSelect }, found: { select: petSelect } }, orderBy: { createdAt: "desc" }, take: 50 }),
      Number.isInteger(reportId) && reportId > 0 ? prisma.petReport.findFirst({ where: { reportId, report: scope(actor) }, select: petSelect }) : null,
    ]);
    return json({ success: true, pets: pets.filter(p => canOperateReport(actor, p.report)), count, matches: matches.filter(m => canOperateReport(actor, m.lost.report) && canOperateReport(actor, m.found.report)), focus: focus && canOperateReport(actor, focus.report) ? focus : null });
  } catch { return json({ success: false, error: "No se pudo cargar el panel de mascotas." }, 500); }
}

export async function POST(request: Request) {
  const actor = await getMonitorActor();
  if (!authorized(actor)) return json({ success: false, error: "Sin permiso." }, 403);
  const body = await request.json().catch(() => null);
  const id = Number(body?.id);
  if (!Number.isInteger(id) || id <= 0) return json({ success: false, error: "Reporte inválido." }, 400);
  try {
    if (body.action === "scan") {
      const pet = await prisma.petReport.findUnique({ where: { reportId: id }, select: { report: { select: reportSelect } } });
      if (!pet || !canOperateReport(actor, pet.report)) return json({ success: false, error: "Reporte no autorizado." }, 403);
      const result = await evaluatePetMatches(id);
      return json({ success: true, ...result });
    }
    if (body.action === "confirmada" || body.action === "descartada") {
      const match = await prisma.petMatch.findUnique({ where: { id }, select: { lost: { select: { report: { select: reportSelect } } }, found: { select: { report: { select: reportSelect } } } } });
      if (!match || !canOperateReport(actor, match.lost.report) || !canOperateReport(actor, match.found.report)) return json({ success: false, error: "Coincidencia no autorizada." }, 403);
      const updated = await prisma.petMatch.updateMany({ where: { id, status: "pendiente" }, data: { status: body.action } });
      if (!updated.count) return json({ success: false, error: "Ya fue revisada." }, 409);
      await audit(actor, "PET_MATCH_REVIEWED", "Coincidencia de mascotas #" + id + ": " + body.action, match.lost.report.id);
      return json({ success: true });
    }
    return json({ success: false, error: "Acción inválida." }, 400);
  } catch { return json({ success: false, error: "No se pudo completar la operación." }, 500); }
}
