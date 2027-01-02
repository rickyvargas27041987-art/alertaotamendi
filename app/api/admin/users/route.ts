import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { retirementBlock, retirementDisposition } from "@/lib/userRetirement";
import { prisma } from "@/lib/prisma";
import { audit, getMonitorActor, hashPassword } from "@/lib/monitorAuth";
import { addDays, addMonths, normalizePlan, normalizeStatus } from "@/lib/subscription";
import { coversZones, parseZones, zoneKey, type CenterZone } from "@/lib/centerZones.mjs";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";
import { centerLicenseInclude } from "@/lib/centerLicense";
import { parsePrice } from "@/lib/customPricing";

async function requireAdmin() {
  const actor = await getMonitorActor();
  return actor?.role === "ADMIN" ? actor : null;
}

const ORGANIZATION_TYPES = ["POLICE", "FIRE", "MEDICAL", "CIVIL_DEFENSE", "MUNICIPAL"] as const;

export async function GET() {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  const users = await prisma.monitoringUser.findMany({ include: { zones: true, ...centerLicenseInclude }, orderBy: { createdAt: "desc" } });
  return NextResponse.json({ success: true, users: users.map(({ passwordHash, ...u }) => u) });
}

export async function POST(request: Request) {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  const body = await request.json();
  const username = String(body.username ?? "").trim().toLowerCase();
  const name = String(body.name ?? "").trim();
  if (username === "admin") return NextResponse.json({ success: false, error: "El nombre admin está reservado para el acceso maestro. Elegí otro usuario." }, { status: 400 });
  const password = String(body.password ?? "");
  const role = ["CENTER_ADMIN", "OPERATOR", "INSTITUTIONAL"].includes(body.role)
    ? String(body.role)
    : "OPERATOR";
  const organizationType = ORGANIZATION_TYPES.includes(body.organizationType)
    ? String(body.organizationType)
    : "MUNICIPAL";
  let zones: CenterZone[];
  try { zones = parseZones(body.zones, localidadesArgentina); } catch (e) {
    return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Jurisdicción inválida." }, { status: 400 });
  }
  const billingEmail = String(body.billingEmail ?? "").trim().toLowerCase() || null;
  const plan = normalizePlan(body.subscriptionPlan);

  if (!/^[a-z0-9._-]{3,40}$/.test(username) || name.length < 2 || password.length < 8) {
    return NextResponse.json({ success: false, error: "Revisá usuario, nombre y contraseña (mínimo 8 caracteres)." }, { status: 400 });
  }

  const now = new Date();
  let subscriptionStatus = "ACTIVE";
  let subscriptionStartedAt: Date | null = now;
  let subscriptionEndsAt: Date | null = null;
  let subscriptionAutoRenew = false;

  if (role !== "ADMIN") {
    if (plan === "TRIAL") subscriptionEndsAt = addDays(now, 15);
    if (plan === "MONTHLY" || plan === "ANNUAL") {
      subscriptionStatus = "PENDING";
      subscriptionStartedAt = null;
      subscriptionAutoRenew = true;
    }
  }

  try {
    const user = await prisma.monitoringUser.create({
      data: {
        username,
        name,
        passwordHash: hashPassword(password),
        role,
        organizationType,
        active: true,
        billingEmail,
        subscriptionPlan: plan,
        subscriptionStatus,
        subscriptionStartedAt,
        subscriptionEndsAt,
        subscriptionAutoRenew,
        zones: {
          create: zones,
        },
      },
      include: { zones: true },
    });
    await audit(actor, "USER_CREATED", `Usuario ${username} (${role} / ${organizationType}) - plan ${user.subscriptionPlan}`);
    const { passwordHash, ...safe } = user;
    return NextResponse.json({ success: true, user: safe }, { status: 201 });
  } catch (e: any) {
    return NextResponse.json({ success: false, error: e?.code === "P2002" ? "Ese usuario ya existe." : "No se pudo crear el usuario." }, { status: 400 });
  }
}

export async function PATCH(request: Request) {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  const body = await request.json();
  const id = Number(body.id);
  if (!Number.isInteger(id)) return NextResponse.json({ success: false, error: "Usuario inválido." }, { status: 400 });

  const current = await prisma.monitoringUser.findUnique({ where: { id }, include: { zones: true, ...centerLicenseInclude } });
  if (!current) return NextResponse.json({ success: false, error: "Usuario no encontrado." }, { status: 404 });
  if (body.accountAction === "restore") {
    if (current.role === "ADMIN" || !current.archivedAt) return NextResponse.json({ success: false, error: "No se puede restaurar esta cuenta." }, { status: 409 });
    const restored = await prisma.$transaction(async tx => {
      const result = await tx.monitoringUser.updateMany({ where: { id, archivedAt: { not: null }, role: { not: "ADMIN" } }, data: { archivedAt: null, active: false } });
      if (result.count !== 1) return false;
      await tx.auditLog.create({ data: { userId: actor.id, actorName: actor.name, actorUsername: actor.username, action: "USER_RESTORED", details: JSON.stringify({ userId: id, username: current.username, active: false }) } });
      return true;
    });
    return NextResponse.json({ success: restored, ...(restored ? {} : { error: "La cuenta cambió. Actualizá el panel." }) }, { status: restored ? 200 : 409 });
  }
  if (current.archivedAt) return NextResponse.json({ success: false, error: "Restaurá la cuenta antes de modificarla." }, { status: 409 });

  if (current.role === "ADMIN" && (body.role && body.role !== "ADMIN" || body.active === false)) {
    return NextResponse.json({ success: false, error: "El superadministrador no puede perder su rol ni ser desactivado desde esta pantalla." }, { status: 400 });
  }

  const data: any = {};
  const changingPrices = "monthlyPrice" in body || "annualPrice" in body;
  const commercialChange = changingPrices || ["billingEmail", "subscriptionPlan", "subscriptionStatus", "subscriptionAction"].some(key => key in body);
  if (current.centerId && commercialChange) return NextResponse.json({ success: false, error: "Administrá la licencia desde Centros de monitoreo." }, { status: 409 });
  if (changingPrices) {
    try {
      if ("monthlyPrice" in body) data.customMonthlyCents = parsePrice(body.monthlyPrice);
      if ("annualPrice" in body) data.customAnnualCents = parsePrice(body.annualPrice);
    } catch (error) {
      return NextResponse.json({ success: false, error: error instanceof Error ? error.message : "Importe inválido." }, { status: 400 });
    }
  }
  if (typeof body.active === "boolean") data.active = body.active;
  if ("role" in body) {
    if (current.role !== "ADMIN" && !["CENTER_ADMIN", "OPERATOR", "INSTITUTIONAL"].includes(body.role)) {
      return NextResponse.json({ success: false, error: "Rol inválido." }, { status: 400 });
    }
    if (current.role !== "ADMIN") data.role = body.role;
  }
  if ("organizationType" in body) {
    if (!ORGANIZATION_TYPES.includes(body.organizationType)) {
      return NextResponse.json({ success: false, error: "Organismo inválido." }, { status: 400 });
    }
    if (current.role !== "ADMIN") data.organizationType = body.organizationType;
  }
  if (typeof body.name === "string" && body.name.trim()) data.name = body.name.trim();
  if (typeof body.password === "string" && body.password.length >= 8) data.passwordHash = hashPassword(body.password);
  if (typeof body.billingEmail === "string") data.billingEmail = body.billingEmail.trim().toLowerCase() || null;
  if (body.subscriptionPlan) data.subscriptionPlan = normalizePlan(body.subscriptionPlan);
  if (body.subscriptionStatus) data.subscriptionStatus = normalizeStatus(body.subscriptionStatus);

  const now = new Date();
  const action = String(body.subscriptionAction ?? "");
  if (action === "COURTESY") {
    data.subscriptionPlan = "COURTESY";
    data.subscriptionStatus = "ACTIVE";
    data.subscriptionStartedAt = now;
    data.subscriptionEndsAt = null;
    data.subscriptionAutoRenew = false;
    data.mpStatus = null;
  } else if (action === "TRIAL_15") {
    data.subscriptionPlan = "TRIAL";
    data.subscriptionStatus = "ACTIVE";
    data.subscriptionStartedAt = now;
    data.subscriptionEndsAt = addDays(now, 15);
    data.subscriptionAutoRenew = false;
    data.mpStatus = null;
  } else if (action === "EXTEND_30") {
    const base = current.subscriptionEndsAt && current.subscriptionEndsAt > now ? current.subscriptionEndsAt : now;
    data.subscriptionPlan = "MONTHLY";
    data.subscriptionStatus = "ACTIVE";
    data.subscriptionStartedAt = current.subscriptionStartedAt ?? now;
    data.subscriptionEndsAt = addDays(base, 30);
    data.subscriptionAutoRenew = false;
  } else if (action === "EXTEND_365") {
    const base = current.subscriptionEndsAt && current.subscriptionEndsAt > now ? current.subscriptionEndsAt : now;
    data.subscriptionPlan = "ANNUAL";
    data.subscriptionStatus = "ACTIVE";
    data.subscriptionStartedAt = current.subscriptionStartedAt ?? now;
    data.subscriptionEndsAt = addDays(base, 365);
    data.subscriptionAutoRenew = false;
  } else if (action === "SUSPEND_SUBSCRIPTION") {
    data.subscriptionStatus = "SUSPENDED";
  } else if (action === "REACTIVATE") {
    data.subscriptionStatus = "ACTIVE";
    if (current.subscriptionPlan === "MONTHLY" && !current.subscriptionEndsAt) data.subscriptionEndsAt = addMonths(now, 1);
    if (current.subscriptionPlan === "ANNUAL" && !current.subscriptionEndsAt) data.subscriptionEndsAt = addMonths(now, 12);
  }

  const hasZonesUpdate = Object.prototype.hasOwnProperty.call(body, "zones");
  let zones: CenterZone[] | null = null;
  const expectedZones = body.expectedZones;
  if (hasZonesUpdate) {
    if (!Array.isArray(expectedZones) || !expectedZones.every((key: unknown) => typeof key === "string")) {
      return NextResponse.json({ success: false, error: "Actualizá el panel antes de editar las jurisdicciones." }, { status: 409 });
    }
    try { zones = parseZones(body.zones, localidadesArgentina, current.zones); }
    catch (e) { return NextResponse.json({ success: false, error: e instanceof Error ? e.message : "Jurisdicción inválida." }, { status: 400 }); }
  }
  const user = await prisma.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT id FROM "MonitoringUser" WHERE id = ${id} FOR UPDATE`;
    const locked = await tx.monitoringUser.findUniqueOrThrow({ where: { id }, include: { zones: true, ...centerLicenseInclude } });
    if (locked.archivedAt) throw new Error("USER_ARCHIVED");
    if (locked.centerId && commercialChange) throw new Error("CENTER_LICENSE_CONFLICT");
    if ((zones || body.active === true) && locked.centerId && (!locked.center || !coversZones(locked.center.zones, zones ?? locked.zones))) throw new Error("CENTER_ZONE_CONFLICT");
    if (changingPrices) {
      await tx.auditLog.create({ data: {
        userId: actor.id, actorName: actor.name, actorUsername: actor.username,
        action: "CUSTOM_PRICES_UPDATED",
        details: JSON.stringify({ userId: id, currency: "ARS", unit: "centavos",
          before: { monthly: current.customMonthlyCents, annual: current.customAnnualCents },
          after: { monthly: data.customMonthlyCents === undefined ? current.customMonthlyCents : data.customMonthlyCents,
            annual: data.customAnnualCents === undefined ? current.customAnnualCents : data.customAnnualCents } }),
      } });
    }
    const updated = await tx.monitoringUser.update({ where: { id }, data });
    if (zones) {
      // The row lock serializes concurrent zone editors for this account.
      const before = await tx.userZone.findMany({ where: { userId: id } });
      if (JSON.stringify(before.map(zoneKey).sort()) !== JSON.stringify([...expectedZones].sort())) throw new Error("ZONE_EDIT_CONFLICT");
      await tx.userZone.deleteMany({ where: { userId: id } });
      await tx.userZone.createMany({ data: zones.map(zone => ({ ...zone, userId: id })) });
      await tx.auditLog.create({ data: { userId: actor.id, actorName: actor.name, actorUsername: actor.username, action: "USER_ZONES_UPDATED", details: JSON.stringify({ userId: id, before: before.map(({ province, district, locality }) => ({ province, district, locality })), after: zones }) } });
    }
    const mustCloseSessions = body.active === false || action === "SUSPEND_SUBSCRIPTION";
    if (mustCloseSessions) await tx.monitorSession.deleteMany({ where: { userId: id } });
    return tx.monitoringUser.findUnique({ where: { id }, include: { zones: true } });
  }).catch((error: unknown) => {
    if (error instanceof Error && error.message === "USER_ARCHIVED") return "archived-user" as const;
    if (error instanceof Error && error.message === "ZONE_EDIT_CONFLICT") return "conflict" as const;
    if (error instanceof Error && error.message === "CENTER_LICENSE_CONFLICT") return "center-license" as const;
    if (error instanceof Error && error.message === "CENTER_ZONE_CONFLICT") return "center-zone" as const;
    throw error;
  });
  if (user === "archived-user") return NextResponse.json({ success: false, error: "La cuenta fue archivada. Actualizá el panel." }, { status: 409 });
  if (user === "center-license") return NextResponse.json({ success: false, error: "La cuenta pertenece a un centro. Administrá su licencia desde Centros." }, { status: 409 });
  if (user === "center-zone") return NextResponse.json({ success: false, error: "Las zonas del usuario exceden la jurisdicción del centro." }, { status: 409 });
  if (user === "conflict") return NextResponse.json({ success: false, error: "Las jurisdicciones cambiaron mientras editabas. Actualizá y volvé a intentar." }, { status: 409 });

  await audit(actor, "USER_UPDATED", `Usuario #${id}: ${JSON.stringify({ active: body.active, role: body.role, organizationType: body.organizationType, subscriptionAction: action || undefined, plan: body.subscriptionPlan, zonesChanged: hasZonesUpdate })}`);
  // Nunca devolver el hash de contraseña en la respuesta de actualización.
  const safe = user ? Object.fromEntries(Object.entries(user).filter(([key]) => key !== "passwordHash")) : null;
  return NextResponse.json({ success: true, user: safe });
}

// Retiro administrativo: se elimina una cuenta sin historia; las que registran
// actividad se archivan para preservar referencias, reportes y auditoría.
export async function DELETE(request: Request) {
  const actor = await requireAdmin();
  if (!actor) return NextResponse.json({ success: false, error: "No autorizado." }, { status: 403 });
  const body = await request.json().catch(() => null);
  const id = body?.id;
  if (!Number.isSafeInteger(id) || id <= 0 || typeof body.confirmedUsername !== "string") {
    return NextResponse.json({ success: false, error: "Confirmación inválida." }, { status: 400 });
  }
  try {
    const result = await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "MonitoringUser" WHERE id = ${id} FOR UPDATE`;
      const user = await tx.monitoringUser.findUnique({ where: { id }, include: {
        zones: true, ...centerLicenseInclude, operationalCodeConfig: { select: { id: true } },
        _count: { select: { assignedReports: true, auditLogs: true, operationalMemberships: true,
          coordinatedOperationalIncidents: true, requestedOperationalResponses: true, operationalIncidentEvents: true } },
      } });
      if (!user) return { error: "Usuario no encontrado.", status: 404 } as const;
      if (body.confirmedUsername.trim() !== user.username) return { error: "El usuario de confirmación no coincide.", status: 400 } as const;
      const block = retirementBlock(user, actor.id);
      if (block) return { error: block, status: 409 } as const;
      const mode = retirementDisposition(user, { ...user._count, operationalCodeConfig: user.operationalCodeConfig ? 1 : 0 });
      await tx.monitorSession.deleteMany({ where: { userId: id } });
      if (mode === "deleted") {
        // No hay referencias operativas: solo se borran cuenta, zonas y sesiones.
        await tx.monitoringUser.delete({ where: { id } });
      } else {
        const now = new Date();
        await tx.monitoringUser.update({ where: { id }, data: { active: false, archivedAt: now } });
        await tx.operationalOrganizationMember.updateMany({ where: { userId: id, active: true }, data: { active: false, isPrimary: false } });
        if (user.operationalCodeConfig) {
          await tx.operationalSession.updateMany({ where: { configId: user.operationalCodeConfig.id, revokedAt: null }, data: { revokedAt: now } });
          await tx.operationalCodeConfig.update({ where: { id: user.operationalCodeConfig.id }, data: { revision: { increment: 1 } } });
        }
      }
      await tx.auditLog.create({ data: { userId: actor.id, actorName: actor.name, actorUsername: actor.username,
        action: mode === "deleted" ? "USER_DELETED" : "USER_ARCHIVED",
        details: JSON.stringify({ userId: id, username: user.username, name: user.name, centerId: user.centerId, mode }) } });
      return { mode } as const;
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    if ("error" in result) return NextResponse.json({ success: false, error: result.error }, { status: result.status });
    return NextResponse.json({ success: true, mode: result.mode });
  } catch (e) {
    console.error("Retiro de usuario:", e instanceof Error ? e.name : "Error");
    return NextResponse.json({ success: false, error: "No se confirmó el retiro. Actualizá el panel y volvé a intentar." }, { status: 409 });
  }
}
