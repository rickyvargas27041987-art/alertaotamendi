import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { approximatePosition, distanceKm, latitudeBounds, longitudeBounds } from "@/lib/communityMap.mjs";
import { consumeRateLimit } from "@/lib/rateLimit";
import { normalizeContact } from "@/lib/petReport.mjs";
import { liveSearch, noStore, cardSelect } from "@/lib/communitySearchServer";
import { publicSearchCard, SEARCH_RADIUS_KM } from "@/lib/communitySearch.mjs";
function json(body: object, status = 200) { return NextResponse.json(body, { status, headers: noStore }); }
export async function POST(request: Request) {
  try {
    const body = await request.json().catch(() => null);
    if (body?.action === "tip") {
      if (!await consumeRateLimit(request, "community-search-tip", 8, 3600)) return json({ error: "Esperá antes de enviar más datos." }, 429);
      const id = typeof body.id === "string" ? body.id : "";
      const description = typeof body.description === "string" ? body.description.trim() : "";
      const phone = body.phone ? normalizeContact(body.phone) : null;
      if (!/^[a-f0-9-]{36}$/i.test(id) || description.length < 10 || description.length > 1000 || (body.phone && !phone)) return json({ error: "Describí lo que sabés (10 a 1000 caracteres) y revisá el teléfono opcional." }, 400);
      const search = await prisma.communitySearch.findFirst({ where: { id, ...liveSearch() }, select: { id: true } });
      if (!search) return json({ error: "Esta búsqueda ya no está disponible." }, 404);
      await prisma.communitySearchTip.create({ data: { searchId: id, description, phone } });
      return json({ success: true });
    }
    if (!await consumeRateLimit(request, "community-search-list", 30, 900)) return json({ error: "Esperá unos minutos para actualizar." }, 429);
    const position = approximatePosition(body?.latitude, body?.longitude);
    if (!position) return json({ error: "Necesitamos tu ubicación para mostrar búsquedas de la zona." }, 400);
    const items = await prisma.communitySearch.findMany({ where: { ...liveSearch(), centerLatitude: latitudeBounds(position), centerLongitude: longitudeBounds(position) }, select: { ...cardSelect, centerLatitude: true, centerLongitude: true }, orderBy: [{ publishedAt: "desc" }, { id: "asc" }], take: 250 });
    const nearby = items.filter(item => distanceKm(position, { latitude: item.centerLatitude, longitude: item.centerLongitude }) <= SEARCH_RADIUS_KM);
    return json({ success: true, district: "A hasta 5 km de tu ubicación", items: nearby.slice(0,100).map(publicSearchCard) });
  } catch { return json({ error: "No se pudo consultar Buscados." }, 503); }
}
