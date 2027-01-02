import type { Prisma } from "@prisma/client";
import { ACTIVE_SEARCH_REPORTS } from "@/lib/communitySearch.mjs";
import { canManageCenter, canOperateReport, type MonitorActor } from "@/lib/monitorAuth";
export const noStore = { "Cache-Control": "private, no-store" };
export function searchManager(actor: MonitorActor | null): actor is MonitorActor {
  return !!actor && canManageCenter(actor) && (actor.role === "ADMIN" || actor.organizationType === "MUNICIPAL");
}
export function searchScope(actor: MonitorActor): Prisma.CommunitySearchWhereInput {
  if (actor.role === "ADMIN") return {};
  return { OR: actor.zones.map(z => ({ province: { equals: z.province, mode: "insensitive" }, district: { equals: z.district, mode: "insensitive" }, ...(z.locality ? { locality: { equals: z.locality, mode: "insensitive" } } : {}) })) };
}
export function sourceAllowed(actor: MonitorActor, source: { province: string | null; district: string | null; locality: string | null }) {
  return !!source.province && !!source.district && canOperateReport(actor, source);
}
export function liveSearch(): Prisma.CommunitySearchWhereInput {
  return { active: true, expiresAt: { gt: new Date() }, OR: [
    { pet: { report: { status: { in: ACTIVE_SEARCH_REPORTS } } } },
    { target: { active: true, type: "VEHICLE" } },
  ] };
}
export const cardSelect = { id: true, category: true, title: true, description: true, locality: true, district: true, publishedAt: true, expiresAt: true } as const;
