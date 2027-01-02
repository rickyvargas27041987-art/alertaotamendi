import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { QUOTA_COOKIE, quotaIdentity, quotaKeys, quotaDecision } from "./citizenReportQuota.mjs";

export function reportIdentity(request: Request, installationId: unknown) {
  return quotaIdentity(request, installationId, process.env.RATE_LIMIT_SECRET || process.env.ADMIN_SESSION_SECRET);
}
export function quotaResponse(body: object, init: { status: number }, identity: ReturnType<typeof reportIdentity>) {
  const res = NextResponse.json(body, { ...init, headers: { "Cache-Control": "private, no-store" } });
  res.cookies.set(QUOTA_COOKIE, identity.token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge: 365 * 86400 });
  return res;
}
async function readQuota(db: Prisma.TransactionClient, identity: string, category: string, now: Date) {
  const keys = quotaKeys(identity, now);
  const counters = await db.requestRateLimit.findMany({ where: { key: { in: [keys.dayKey, keys.monthKey] } } });
  const count = (key: string) => counters.find(c => c.key === key)?.count ?? 0;
  return { ...keys, ...quotaDecision(count(keys.dayKey), count(keys.monthKey), category) };
}
export async function previewReportQuota(identity: string, category: string) {
  const { allowed, reviewOnly, dailyRemaining, monthlyRemaining, message } = await readQuota(prisma, identity, category, new Date());
  return { allowed, reviewOnly, dailyRemaining, monthlyRemaining, message };
}
export async function lockReportQuota(tx: Prisma.TransactionClient, identity: string, category: string) {
  // Both calendar counters and Report creation share one transaction/lock.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"citizen-report-quota:" + identity}, 0))`;
  const now = new Date();
  const quota = await readQuota(tx, identity, category, now);
  if (quota.allowed) {
    for (const key of [quota.dayKey, quota.monthKey]) {
      await tx.requestRateLimit.upsert({
        where: { key }, create: { key, count: 1, windowStart: now, expiresAt: quota.expiresAt },
        update: { count: { increment: 1 } },
      });
    }
  }
  return { allowed: quota.allowed, reviewOnly: quota.reviewOnly, message: quota.message };
}

// Reuse the authenticated weather sync to discard only expired quota counters.
export async function pruneReportQuota() {
  await prisma.requestRateLimit.deleteMany({ where: {
    expiresAt: { lt: new Date() },
    OR: [{ key: { startsWith: "citizen-day-v1:" } }, { key: { startsWith: "citizen-month-v1:" } }],
  } });
}
