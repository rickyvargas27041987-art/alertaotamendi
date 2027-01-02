import { cookies } from "next/headers";
import { createHash, createHmac, randomBytes, scryptSync, timingSafeEqual } from "crypto";
import { prisma } from "@/lib/prisma";
import { centerLicenseInclude, monitoringHasAccess } from "@/lib/centerLicense";

export type MonitorActor = {
  kind: "legacy_admin" | "user";
  id: number | null;
  username: string;
  name: string;
  role: "ADMIN" | "CENTER_ADMIN" | "OPERATOR" | "INSTITUTIONAL";
  organizationType: "POLICE" | "FIRE" | "MEDICAL" | "CIVIL_DEFENSE" | "MUNICIPAL";
  zones: Array<{ province: string; district: string; locality: string | null }>;
  subscription?: {
    plan: string;
    status: string;
    endsAt: Date | null;
    autoRenew: boolean;
    mpStatus: string | null;
  };
};

const SESSION_COOKIE = "monitor_session";
const SESSION_HOURS = 8;
const SESSION_MS = SESSION_HOURS * 60 * 60 * 1000;
const RENEW_BEFORE_MS = SESSION_MS / 2;

export function createLegacyAdminToken(secret: string) {
  const payload = Buffer.from(JSON.stringify({
    exp: Date.now() + SESSION_HOURS * 60 * 60 * 1000,
    nonce: randomBytes(16).toString("base64url"),
  })).toString("base64url");
  const signature = createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

function legacyTokenExpiration(token: string, secret: string): number | null {
  try {
    const [payload, signature] = token.split(".");
    if (!payload || !signature) return null;
    const expected = createHmac("sha256", secret).update(payload).digest();
    const received = Buffer.from(signature, "base64url");
    if (expected.length !== received.length || !timingSafeEqual(expected, received)) return null;
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: number };
    return Number.isFinite(data.exp) && Number(data.exp) > Date.now() ? Number(data.exp) : null;
  } catch {
    return null;
  }
}

export function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  const hash = scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, stored: string) {
  try {
    const [salt, storedHash] = stored.split(":");
    if (!salt || !storedHash) return false;
    const candidate = scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, "hex");
    return candidate.length === expected.length && timingSafeEqual(candidate, expected);
  } catch {
    return false;
  }
}

export function hashSessionToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

export async function createUserSession(userId: number) {
  const token = randomBytes(32).toString("base64url");
  const tokenHash = hashSessionToken(token);
  const expiresAt = new Date(Date.now() + SESSION_HOURS * 60 * 60 * 1000);
  await prisma.monitorSession.create({ data: { userId, tokenHash, expiresAt } });
  return { token, expiresAt };
}

export async function getMonitorActor(renew = false): Promise<MonitorActor | null> {
  const store = await cookies();
  const legacy = store.get("admin_session")?.value;
  const legacySecret = process.env.ADMIN_SESSION_SECRET;
  const legacyExpiration = legacy && legacySecret ? legacyTokenExpiration(legacy, legacySecret) : null;
  if (legacyExpiration && legacySecret) {
    if (renew && legacyExpiration - Date.now() <= RENEW_BEFORE_MS) {
      store.set("admin_session", createLegacyAdminToken(legacySecret), { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: SESSION_MS / 1000, path: "/" });
    }
    return { kind: "legacy_admin", id: null, username: "admin", name: "Administrador", role: "ADMIN", organizationType: "MUNICIPAL", zones: [], subscription: { plan: "COURTESY", status: "ACTIVE", endsAt: null, autoRenew: false, mpStatus: null } };
  }

  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  const session = await prisma.monitorSession.findUnique({
    where: { tokenHash: hashSessionToken(token) },
    include: { user: { include: { zones: true, ...centerLicenseInclude } } },
  });
  if (!session || session.expiresAt <= new Date() || !session.user.active) return null;
  if (!monitoringHasAccess(session.user)) return null;
  if (renew && session.expiresAt.getTime() - Date.now() <= RENEW_BEFORE_MS) {
    const now = new Date();
    const renewed = await prisma.monitorSession.updateMany({
      where: { tokenHash: hashSessionToken(token), expiresAt: { gt: now } },
      data: { expiresAt: new Date(now.getTime() + SESSION_MS) },
    });
    if (renewed.count !== 1) return null;
    store.set(SESSION_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: SESSION_MS / 1000, path: "/" });
  }
  return {
    kind: "user",
    id: session.user.id,
    username: session.user.username,
    name: session.user.name,
    role: session.user.role as MonitorActor["role"],
    organizationType: session.user.organizationType as MonitorActor["organizationType"],
    zones: session.user.zones.map(z => ({ province: z.province, district: z.district, locality: z.locality })),
    subscription: {
      plan: session.user.center?.subscriptionPlan ?? session.user.subscriptionPlan,
      status: session.user.center?.subscriptionStatus ?? session.user.subscriptionStatus,
      endsAt: session.user.center ? session.user.center.subscriptionEndsAt : session.user.subscriptionEndsAt,
      autoRenew: session.user.center ? false : session.user.subscriptionAutoRenew,
      mpStatus: session.user.center ? null : session.user.mpStatus,
    },
  };
}

const ORGANIZATION_CATEGORIES: Record<MonitorActor["organizationType"], string[]> = {
  POLICE: ["Delito / Robo", "Persona sospechosa", "Vehículo sospechoso", "Accidente", "Emergencia"],
  FIRE: ["Incendio", "Accidente", "Emergencia"],
  MEDICAL: ["Accidente", "Emergencia"],
  CIVIL_DEFENSE: ["Defensa Civil", "Incendio", "Accidente", "Emergencia"],
  MUNICIPAL: ["Delito / Robo", "Persona sospechosa", "Vehículo sospechoso", "Accidente", "Incendio", "Emergencia", "Defensa Civil", "Mascotas perdidas"],
};

function organizationAllowsReport(actor: MonitorActor, report: { category?: string | null }) {
  if (actor.role === "ADMIN") return true;
  if (!report.category) return true;
  return ORGANIZATION_CATEGORIES[actor.organizationType]?.includes(report.category) ?? false;
}

function zoneAllowsReport(actor: MonitorActor, report: { province: string | null; district: string | null; locality: string | null }) {
  if (actor.role === "ADMIN") return true;
  if (!report.province || !report.district) return false;
  const norm = (s: string | null) => (s ?? "").trim().toLocaleLowerCase("es-AR");
  return actor.zones.some(z =>
    norm(z.province) === norm(report.province) &&
    norm(z.district) === norm(report.district) &&
    (!z.locality || norm(z.locality) === norm(report.locality))
  );
}

export function canViewReport(actor: MonitorActor, report: { category?: string | null; province: string | null; district: string | null; locality: string | null }) {
  return organizationAllowsReport(actor, report) && zoneAllowsReport(actor, report);
}

export function canOperateReport(actor: MonitorActor, report: { category?: string | null; province: string | null; district: string | null; locality: string | null }) {
  return actor.role !== "INSTITUTIONAL" && organizationAllowsReport(actor, report) && zoneAllowsReport(actor, report);
}

export function canManageCenter(actor: MonitorActor) {
  return actor.role === "ADMIN" || actor.role === "CENTER_ADMIN" || actor.role === "OPERATOR";
}

export function canOverrideAssignments(actor: MonitorActor) {
  return actor.role === "ADMIN" || actor.role === "CENTER_ADMIN";
}

export async function audit(actor: MonitorActor, action: string, details?: string, reportId?: number) {
  try {
    await prisma.auditLog.create({ data: { userId: actor.id, actorName: actor.name, actorUsername: actor.username, action, details: details ?? null, reportId: reportId ?? null } });
  } catch (error) {
    console.error("No se pudo registrar auditoría:", error);
  }
}

export const monitorSessionCookie = { name: SESSION_COOKIE, maxAge: SESSION_HOURS * 60 * 60 };
