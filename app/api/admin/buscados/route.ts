import { after, NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { audit, getMonitorActor, type MonitorActor } from "@/lib/monitorAuth";
import { cardSelect, liveSearch, noStore, searchManager, searchScope, sourceAllowed } from "@/lib/communitySearchServer";
import { ACTIVE_SEARCH_REPORTS, publicSearchText, searchPhoto, SEARCH_DAYS, searchTownCenter } from "@/lib/communitySearch.mjs";
import { notifyCommunitySearch } from "@/lib/communitySearchPush";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";
import { approximatePosition } from "@/lib/communityMap.mjs";
export const maxDuration = 60;
const adminSelect = { ...cardSelect, province: true, active: true, notificationStatus: true, notificationSent: true, notificationFailed: true, petReportId: true, trackingTargetId: true, _count: { select: { tips: { where: { reviewed: false } } } } } as const;
function json(body: object, status = 200) { return NextResponse.json(body, { status, headers: noStore }); }
async function getSource(actor: MonitorActor, type: string, id: number) {
  if (!Number.isSafeInteger(id) || id <= 0) return null;
  if (type === "pet") {
    const pet = await prisma.petReport.findUnique({ where: { reportId: id }, select: { kind: true, report: { select: { id: true, description: true, status: true, province: true, district: true, locality: true, imageUrl: true, latitude: true, longitude: true } } } });
    if (!pet || !sourceAllowed(actor, pet.report)) return null;
    return { ...pet.report, active: ACTIVE_SEARCH_REPORTS.includes(pet.report.status), category: pet.kind === "lost" ? "Mascota perdida" : "Mascota encontrada", sourceType: "pet", center: approximatePosition(pet.report.latitude, pet.report.longitude) ?? searchTownCenter(pet.report, localidadesArgentina), centerLabel: pet.report.latitude != null && pet.report.longitude != null ? "Ubicación del reporte" : "Centro de la localidad" };
  }
  if (type === "vehicle") {
    const target = await prisma.trackingTarget.findUnique({ where: { id }, select: { id: true, type: true, active: true, title: true, province: true, district: true, locality: true, imageUrl: true } });
    if (!target || target.type !== "VEHICLE" || !sourceAllowed(actor, target)) return null;
    return { ...target, category: "Vehículo buscado", sourceType: "vehicle", center: searchTownCenter(target, localidadesArgentina), centerLabel: "Centro de la localidad" };
  }
  return null;
}
export async function GET(request: Request) {
  const actor = await getMonitorActor();
  if (!searchManager(actor)) return json({ error: "Sin permiso para gestionar Buscados." }, 403);
  try {
    const q = new URL(request.url).searchParams;
    if (q.get("summary") === "1") {
      const pending = await prisma.communitySearchTip.count({ where: { reviewed: false, search: searchScope(actor) } });
      return json({ success: true, pending });
    }
    const id = q.get("search");
    if (id) {
      const search = await prisma.communitySearch.findFirst({ where: { id, ...searchScope(actor) }, select: adminSelect });
      if (!search) return json({ error: "Búsqueda no autorizada." }, 404);
      const tips = await prisma.communitySearchTip.findMany({ where: { searchId: id }, orderBy: [{ reviewed: "asc" }, { createdAt: "desc" }], take: 100 });
      return json({ success: true, search, tips });
    }
    const sourceType = q.get("type") || "";
    const source = sourceType ? await getSource(actor, sourceType, Number(q.get("id"))) : null;
    if (sourceType && !source) return json({ error: "El seguimiento no existe o no está autorizado." }, 404);
    const items = await prisma.communitySearch.findMany({ where: searchScope(actor), select: adminSelect, orderBy: { publishedAt: "desc" }, take: 100 });
    return json({ success: true, source, items });
  } catch { return json({ error: "No se pudo cargar Buscados. Verificá la migración y la conexión." }, 503); }
}
export async function POST(request: Request) {
  const actor = await getMonitorActor();
  if (!searchManager(actor)) return json({ error: "Sin permiso." }, 403);
  const body = await request.json().catch(() => null);
  try {
    if (body?.action === "withdraw" || body?.action === "review") {
      const id = typeof body.id === "string" ? body.id : "";
      const row = await prisma.communitySearch.findFirst({ where: { id, ...searchScope(actor) }, select: { id: true } });
      if (!row) return json({ error: "Búsqueda no autorizada." }, 404);
      if (body.action === "withdraw") {
        await prisma.communitySearch.update({ where: { id }, data: { active: false } });
        await audit(actor, "COMMUNITY_SEARCH_WITHDRAWN", id);
      } else {
        const result = await prisma.communitySearchTip.updateMany({ where: { id: Number(body.tipId), searchId: id }, data: { reviewed: true } });
        if (!result.count) return json({ error: "Dato no encontrado." }, 404);
        await audit(actor, "COMMUNITY_SEARCH_TIP_REVIEWED", id);
      }
      return json({ success: true });
    }
    if (body?.action !== "publish" || body.approved !== true) return json({ error: "Confirmá la revisión y autorización de la foto." }, 400);
    const source = await getSource(actor, body.type, Number(body.sourceId));
    if (!source || !source.active || !source.province || !source.district || !source.center) return json({ error: "El seguimiento debe estar activo y tener jurisdicción y ubicación de referencia." }, 400);
    const category = source.sourceType === "pet" ? source.category : body.category;
    if (source.sourceType === "vehicle" && !["Vehículo buscado", "Bicicleta buscada"].includes(category)) return json({ error: "Seleccioná un tipo de bien perdido o robado." }, 400);
    const title = publicSearchText(body.title, 3, 70);
    const description = publicSearchText(body.description, 5, 220);
    const photo = searchPhoto(body.photo);
    if (!title || !description || !photo) return json({ error: "Completá la foto y el texto público, sin teléfonos ni datos privados." }, 400);
    const where = source.sourceType === "pet" ? { petReportId: source.id } : { trackingTargetId: source.id };
    const data = { centerLatitude: source.center.latitude, centerLongitude: source.center.longitude, category, title, description, photo: new Uint8Array(photo), province: source.province, district: source.district, locality: source.locality, active: true, publishedAt: new Date(), expiresAt: new Date(Date.now() + SEARCH_DAYS * 86400000) };
    const row = await prisma.communitySearch.upsert({ where, create: { ...where, ...data }, update: data, select: { id: true } });
    // Si se finalizó el caso durante la aprobación, no dejarlo publicado.
    const live = await prisma.communitySearch.findFirst({ where: { id: row.id, ...liveSearch() }, select: { id: true } });
    if (!live) {
      await prisma.communitySearch.update({ where: { id: row.id }, data: { active: false } });
      return json({ error: "El caso ya no está activo." }, 409);
    }
    await audit(actor, "COMMUNITY_SEARCH_PUBLISHED", row.id);
    after(async () => { try { await notifyCommunitySearch(row.id); } catch { console.error("No se pudo iniciar el envío de Buscados"); } });
    return json({ success: true, id: row.id });
  } catch { return json({ error: "No se pudo guardar la operación." }, 500); }
}
