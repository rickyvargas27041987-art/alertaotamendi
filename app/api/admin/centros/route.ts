import { NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { getMonitorActor } from "@/lib/monitorAuth";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";
import { coversZones, parseZones } from "@/lib/centerZones.mjs";
import { centerHasAccess, eligibleForCenter, extendLicense } from "@/lib/centerLicense";
import { parsePrice } from "@/lib/customPricing";
import { createCenterCheckout, reconcileCenterContract } from "@/lib/centerPayments";

const fail = (error: string, status = 400) => NextResponse.json({ success: false, error }, { status });
const validId = (id: unknown): id is number => typeof id === "number" && Number.isSafeInteger(id) && id > 0;
function text(value: unknown, max: number) { return typeof value === "string" ? value.trim().slice(0, max) : ""; }

export async function GET() {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return fail("No autorizado.", 403);
  const [centers, allUsers] = await Promise.all([
    prisma.monitoringCenter.findMany({ orderBy: { name: "asc" }, include: {
      zones: true,
      users: { where: { archivedAt: null }, select: { id: true, username: true, name: true, role: true, active: true, zones: true } },
      events: { orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: 30 },
    } }),
    prisma.monitoringUser.findMany({ where: { role: { not: "ADMIN" }, centerId: null }, include: { zones: true }, orderBy: { name: "asc" } }),
  ]);
  return NextResponse.json({ success: true, centers, eligibleUsers: allUsers.filter(eligibleForCenter)
    .map(({ id, username, name, role, zones }) => ({ id, username, name, role, zones })) });
}

export async function POST(request: Request) {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return fail("No autorizado.", 403);
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object") return fail("Solicitud inválida.");
  try {
    const name = text(body.name, 150);
    if (name.length < 2) return fail("Ingresá el nombre del centro.");
    const zones = parseZones(body.zones, localidadesArgentina);
    const center = await prisma.$transaction(async tx => {
      const created = await tx.monitoringCenter.create({ data: {
        name, billingEmail: text(body.billingEmail, 200) || null,
        monthlyCents: parsePrice(body.monthlyPrice ?? ""), annualCents: parsePrice(body.annualPrice ?? ""),
        zones: { create: zones },
        // La creación no habilita ni factura usuarios automáticamente.
        subscriptionStatus: "PENDING",
      } });
      await tx.monitoringCenterEvent.create({ data: { centerId: created.id, action: "CENTER_CREATED", details: actor.username } });
      return created;
    });
    return NextResponse.json({ success: true, id: center.id }, { status: 201 });
  } catch (e) { return fail(e instanceof Error ? e.message : "No se pudo crear el centro."); }
}

export async function PATCH(request: Request) {
  const actor = await getMonitorActor();
  if (actor?.role !== "ADMIN") return fail("No autorizado.", 403);
  const body = await request.json().catch(() => null);
  if (!body || !validId(body.id) || typeof body.action !== "string") return fail("Solicitud inválida.");
  const centerId = body.id;
  if (body.action === "checkout") return createCenterCheckout(centerId, body.plan, body.confirmedCents, actor.username);
  if (body.action === "reconcile" || body.action === "release") return reconcileCenterContract(centerId, body.action, body.contractId, actor.username);
  try {
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "MonitoringCenter" WHERE id = ${centerId} FOR UPDATE`;
      const center = await tx.monitoringCenter.findUnique({ where: { id: centerId }, include: { zones: true, users: { include: { zones: true } } } });
      if (!center) throw new Error("Centro inexistente.");
      if (body.updatedAt !== center.updatedAt.toISOString()) throw new Error("El centro cambió. Actualizá el panel y volvé a intentar.");
      let action = body.action;
      let details = actor.username;
      let amountCents: number | null = null;
      let reference: string | null = null;
      let data: Prisma.MonitoringCenterUpdateInput = { updatedAt: new Date() };
      if (action === "settings") {
        const name = text(body.name, 150);
        if (name.length < 2) throw new Error("Ingresá el nombre.");
        data = { ...data, name, billingEmail: text(body.billingEmail, 200) || null };
      } else if (action === "prices") {
        data = { ...data, monthlyCents: parsePrice(body.monthlyPrice), annualCents: parsePrice(body.annualPrice) };
      } else if (action === "zones") {
        const zones = parseZones(body.zones, localidadesArgentina, center.zones);
        if (center.users.some(u => !u.archivedAt && !coversZones(zones, u.zones))) throw new Error("Hay usuarios que quedarían fuera de la jurisdicción. Ajustá sus zonas o desvinculalos antes.");
        await tx.monitoringCenterZone.deleteMany({ where: { centerId } });
        await tx.monitoringCenterZone.createMany({ data: zones.map(z => ({ ...z, centerId })) });
        details = JSON.stringify({ actor: actor.username, before: center.zones, after: zones });
      } else if (action === "link" || action === "unlink") {
        if (!validId(body.userId)) throw new Error("Usuario inválido.");
        await tx.$queryRaw`SELECT id FROM "MonitoringUser" WHERE id = ${body.userId} FOR UPDATE`;
        const user = await tx.monitoringUser.findUnique({ where: { id: body.userId }, include: { zones: true } });
        if (!user || user.archivedAt) throw new Error("Usuario inexistente o archivado.");
        if (action === "link") {
          if (!centerHasAccess(center)) throw new Error("Habilitá primero una licencia vigente.");
          if (!eligibleForCenter(user)) throw new Error("Solo se pueden vincular cuentas de prueba o cortesía sin contrato ni pago individual.");
          if (!coversZones(center.zones, user.zones)) throw new Error("Las zonas del usuario exceden la jurisdicción del centro.");
          await tx.monitoringUser.update({ where: { id: user.id }, data: { centerId } });
        } else {
          if (user.centerId !== centerId) throw new Error("La cuenta no pertenece al centro.");
          await tx.monitoringUser.update({ where: { id: user.id }, data: { centerId: null } });
        }
        details = JSON.stringify({ actor: actor.username, userId: user.id, username: user.username });
      } else if (action === "enable" || action === "disable") {
        data.active = action === "enable";
      } else if (["COURTESY", "TRIAL", "MONTHLY", "ANNUAL", "manual-payment"].includes(action)) {
        if (center.mpPreapprovalId || center.checkoutState) throw new Error("Hay una suscripción o solicitud de Mercado Pago. Revisala antes de cambiar la licencia manualmente.");
        if (action === "COURTESY") {
          data = { ...data, subscriptionPlan: "COURTESY", subscriptionStatus: "ACTIVE", subscriptionEndsAt: null };
        } else if (action === "TRIAL") {
          const days = Number(body.days);
          if (!Number.isInteger(days) || days < 1 || days > 90) throw new Error("La prueba debe durar entre 1 y 90 días.");
          data = { ...data, subscriptionPlan: "TRIAL", subscriptionStatus: "ACTIVE", subscriptionEndsAt: new Date(Date.now() + days * 86400000) };
        } else {
          const plan = action === "manual-payment" ? body.plan : action;
          if (!["MONTHLY", "ANNUAL"].includes(plan)) throw new Error("Plan inválido.");
          if (action === "manual-payment") {
            amountCents = parsePrice(body.amount);
            const ref = text(body.reference, 150);
            if (!amountCents || !ref) throw new Error("Ingresá monto recibido y referencia única.");
            reference = "manual:" + ref;
          }
          data = { ...data, subscriptionPlan: plan, subscriptionStatus: "ACTIVE", subscriptionEndsAt: extendLicense(center.subscriptionEndsAt, plan === "ANNUAL" ? 12 : 1) };
          details = JSON.stringify({ actor: actor.username, plan, endsAt: data.subscriptionEndsAt, paymentRecorded: action === "manual-payment" });
        }
      } else throw new Error("Acción inválida.");
      await tx.monitoringCenter.update({ where: { id: centerId }, data });
      await tx.monitoringCenterEvent.create({ data: { centerId, action, details, amountCents, reference } });
    }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });
    return NextResponse.json({ success: true });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") return fail("Esta referencia de pago ya fue registrada.", 409);
    return fail(e instanceof Error ? e.message : "No se pudo actualizar el centro.", 409);
  }
}
