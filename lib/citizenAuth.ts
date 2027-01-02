import { createHash, randomBytes } from "node:crypto";
import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { prisma } from "@/lib/prisma";
import type { Prisma } from "@prisma/client";
import { citizenWriteDecision } from "./citizenAccountPolicy.mjs";

export const CITIZEN_COOKIE = "otam_citizen_session";
const SESSION_MS = 90 * 86400000;
const RENEW_MS = 30 * 86400000;
export const privateHeaders = { "Cache-Control": "private, no-store" };
type DB = Prisma.TransactionClient;
const hash = (token: string) => createHash("sha256").update(token).digest("hex");

export async function citizenAccess(db: DB = prisma) {
  const config = await db.citizenAccessConfig.findUnique({ where: { id: 1 } });
  const mode = config?.mode ?? "OFF";
  const token = (await cookies()).get(CITIZEN_COOKIE)?.value;
  const tokenHash = token && /^[a-zA-Z0-9_-]{43}$/.test(token) ? hash(token) : null;
  const session = tokenHash ? await db.citizenSession.findUnique({
    where: { tokenHash },
    select: { expiresAt: true, citizen: { select: { id: true, email: true, active: true, verifiedAt: true } } },
  }) : null;
  const unexpired = session && session.expiresAt > new Date() ? session : null;
  const account = unexpired?.citizen.active ? unexpired.citizen : null;
  const decision = citizenWriteDecision(mode, Boolean(account), Boolean(unexpired && !unexpired.citizen.active));
  return { mode, account, decision, token, tokenHash, expiresAt: unexpired?.expiresAt ?? null };
}

// When creating evidence, the policy and suspension state are checked again in
// the same transaction as the write. Shared locks permit concurrent reports.
export async function lockCitizenWrite(tx: DB) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended('citizen-access-policy', 0))`;
  const first = await citizenAccess(tx);
  if (first.account) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended(${"citizen-account:" + first.account.id}, 0))`;
    return citizenAccess(tx);
  }
  return first;
}
export function citizenDenied(access: Awaited<ReturnType<typeof citizenAccess>>) {
  return NextResponse.json({ success: false, error: access.decision.message, message: access.decision.message, code: access.decision.code }, { status: access.decision.status, headers: privateHeaders });
}
export function citizenCookie(response: NextResponse, token: string, maxAge = SESSION_MS / 1000) {
  response.cookies.set(CITIZEN_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", path: "/", maxAge });
  return response;
}
export function publicAccount(access: Awaited<ReturnType<typeof citizenAccess>>) {
  return { mode: access.mode, account: access.account ? { email: access.account.email, verifiedAt: access.account.verifiedAt } : null, suspended: access.decision.code === "ACCOUNT_SUSPENDED" };
}
export async function renewCitizenSession(access: Awaited<ReturnType<typeof citizenAccess>>, response: NextResponse) {
  if (!access.account || !access.tokenHash || !access.token || !access.expiresAt || access.expiresAt.getTime() - Date.now() > RENEW_MS) return response;
  const updated = await prisma.citizenSession.updateMany({ where: { tokenHash: access.tokenHash, expiresAt: { gt: new Date() }, citizen: { active: true } }, data: { expiresAt: new Date(Date.now() + SESSION_MS) } });
  return updated.count ? citizenCookie(response, access.token) : response;
}
export async function createCitizenSession(email: string, authUserId: string) {
  return prisma.$transaction(async tx => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(hashtextextended('citizen-access-policy', 0))`;
    const config = await tx.citizenAccessConfig.findUnique({ where: { id: 1 } });
    if (!config || config.mode === "OFF") return { kind: "off" } as const;
    // Verified email is stable across reinstalls, and recreating Supabase auth
    // identity for that email cannot reset a suspension.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"citizen-email:" + hash(email)}, 0))`;
    const account = await tx.citizenAccount.findUnique({ where: { email }, select: { id: true } })
      ?? await tx.citizenAccount.create({ data: { email, authUserId }, select: { id: true } });
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${"citizen-account:" + account.id}, 0))`;
    const fresh = await tx.citizenAccount.findUniqueOrThrow({ where: { id: account.id } });
    if (!fresh.active) return { kind: "suspended" } as const;
    const token = randomBytes(32).toString("base64url");
    await tx.citizenAccount.update({ where: { id: fresh.id }, data: { authUserId, lastLoginAt: new Date() } });
    await tx.citizenSession.create({ data: { citizenId: fresh.id, tokenHash: hash(token), expiresAt: new Date(Date.now() + SESSION_MS) } });
    return { kind: "session", token } as const;
  });
}
export async function logoutCitizen(access: Awaited<ReturnType<typeof citizenAccess>>) {
  if (access.tokenHash) await prisma.citizenSession.deleteMany({ where: { tokenHash: access.tokenHash } });
}

export async function pruneCitizenSessions() {
  await prisma.citizenSession.deleteMany({ where: { expiresAt: { lt: new Date() } } });
}
