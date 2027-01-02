import { prisma } from "@/lib/prisma";
import { distanceKm, latitudeBounds, longitudeBounds } from "@/lib/communityMap.mjs";
import { SEARCH_RADIUS_KM } from "@/lib/communitySearch.mjs";
import { liveSearch } from "@/lib/communitySearchServer";
import { sendFcmNotification } from "@/lib/fcm";
import { sendWebPush } from "@/lib/webPush";
import { brandedNotificationTitle } from "@/lib/notificationBrand.mjs";

// Claim once per approved case. No automatic repeat sends on refresh or renewal.
export async function notifyCommunitySearch(id: string) {
  let sent = 0, failed = 0;
  const claim = await prisma.communitySearch.updateMany({ where: { id, notificationStartedAt: null, ...liveSearch() }, data: { notificationStartedAt: new Date(), notificationStatus: "sending" } });
  if (!claim.count) return;
  try {
    const search = await prisma.communitySearch.findFirst({ where: { id, ...liveSearch() }, select: { title: true, category: true, centerLatitude: true, centerLongitude: true } });
    if (!search) { await prisma.communitySearch.update({ where: { id }, data: { notificationStatus: "withdrawn" } }); return; }
    const origin = { latitude: search.centerLatitude, longitude: search.centerLongitude };
    const where = { enabled: true, latitude: latitudeBounds(origin), longitude: longitudeBounds(origin) };
    const [web, fcm] = await Promise.all([prisma.pushSubscription.findMany({ where }), prisma.fcmDevice.findMany({ where })]);
    const payload = { title: brandedNotificationTitle("🔎 Se busca"), body: search.category + ": " + search.title + ". Consultá la foto y colaborá desde Buscados.", url: "/?buscados="+id+"#buscados", tag: "buscados-"+id, priority: "normal" as const, channel: "public" as const };
    const jobs = [
      ...web.filter(t => distanceKm(origin, t) <= SEARCH_RADIUS_KM).map(t => async () => {
        const r = await sendWebPush(t, payload);
        if (!r.ok && [404,410].includes(r.status)) await prisma.pushSubscription.updateMany({ where: { id: t.id, endpoint: t.endpoint }, data: { enabled: false } });
        return r.ok;
      }),
      ...fcm.filter(t => distanceKm(origin, t) <= SEARCH_RADIUS_KM).map(t => async () => {
        const r = await sendFcmNotification(t.token, { ...payload, showWhenBackground: true });
        if (r.invalidToken) await prisma.fcmDevice.updateMany({ where: { id: t.id, token: t.token }, data: { enabled: false } });
        return r.ok;
      }),
    ];
    const deadline = Date.now()+45000;
    let stopped = false;
    for (let i=0; i<jobs.length; i+=15) {
      if (Date.now()>deadline || !await prisma.communitySearch.findFirst({ where: { id, ...liveSearch() }, select: { id: true } })) { stopped = true; break; }
      const results = await Promise.allSettled(jobs.slice(i,i+15).map(job=>job()));
      for (const r of results) { if (r.status==="fulfilled" && r.value) sent++; else failed++; }
      await prisma.communitySearch.update({ where: { id }, data: { notificationSent: sent, notificationFailed: failed } });
    }
    await prisma.communitySearch.update({ where: { id }, data: { notificationStatus: stopped ? "partial" : failed ? "partial" : "complete", notificationSent: sent, notificationFailed: failed } });
  } catch {
    await prisma.communitySearch.updateMany({ where: { id }, data: { notificationStatus: "partial", notificationSent: sent, notificationFailed: failed } });
  }
}
