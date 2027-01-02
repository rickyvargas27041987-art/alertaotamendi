import { NextResponse } from "next/server";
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
    const locked = await tx.monitoringUser.findUniqueOrThrow({ where: { id }, include: { ...centerLicenseInclude } });
    if (locked.centerId && commercialChange) throw new Error("CENTER_LICENSE_CONFLICT");
    if (zones && locked.centerId && (!locked.center || !coversZones(locked.center.zones, zones))) throw new Error("CENTER_ZONE_CONFLICT");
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
    if (error instanceof Error && error.message === "ZONE_EDIT_CONFLICT") return "conflict" as const;
    if (error instanceof Error && error.message === "CENTER_LICENSE_CONFLICT") return "center-license" as const;
    if (error instanceof Error && error.message === "CENTER_ZONE_CONFLICT") return "center-zone" as const;
    throw error;
  });
  if (user === "center-license") return NextResponse.json({ success: false, error: "La cuenta pertenece a un centro. Administrá su licencia desde Centros." }, { status: 409 });
  if (user === "center-zone") return NextResponse.json({ success: false, error: "Las zonas del usuario exceden la jurisdicción del centro." }, { status: 409 });
  if (user === "conflict") return NextResponse.json({ success: false, error: "Las jurisdicciones cambiaron mientras editabas. Actualizá y volvé a intentar." }, { status: 409 });

  await audit(actor, "USER_UPDATED", `Usuario #${id}: ${JSON.stringify({ active: body.active, role: body.role, organizationType: body.organizationType, subscriptionAction: action || undefined, plan: body.subscriptionPlan, zonesChanged: hasZonesUpdate })}`);
  // Nunca devolver el hash de contraseña en la respuesta de actualización.
  const safe = user ? Object.fromEntries(Object.entries(user).filter(([key]) => key !== "passwordHash")) : null;
  return NextResponse.json({ success: true, user: safe });
}
