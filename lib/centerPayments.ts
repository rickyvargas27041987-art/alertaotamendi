import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { recurringTerms } from "@/lib/customPricing";
import { invoiceDecision, exactCents } from "@/lib/centerPaymentRules.mjs";
import { extendLicense } from "@/lib/centerLicense";

const fail = (error: string, status: number) => NextResponse.json({ success: false, error }, { status });
const centerRef = (id: number) => `monitor-center-${id}`;
function refId(value: unknown) {
  const m = /^monitor-center-(\d+)$/.exec(String(value ?? ""));
  return m && Number.isSafeInteger(Number(m[1])) ? Number(m[1]) : null;
}
function validCheckoutUrl(value: unknown): value is string {
  if (typeof value !== "string") return false;
  try { const url = new URL(value); return url.protocol === "https:" && /(^|\.)mercadopago\.com(\.[a-z]{2})?$/.test(url.hostname); } catch { return false; }
}
export async function createCenterCheckout(id: number, plan: unknown, confirmedCents: unknown, username: string) {
  if (plan !== "MONTHLY" && plan !== "ANNUAL") return fail("Plan inválido.", 400);
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return fail("Mercado Pago no está configurado.", 503);
  const center = await prisma.monitoringCenter.findUnique({ where: { id } });
  if (!center || !center.active) return fail("Centro inexistente o deshabilitado.", 404);
  const amount = plan === "MONTHLY" ? center.monthlyCents : center.annualCents;
  if (!amount || amount !== confirmedCents || !center.billingEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(center.billingEmail)) return fail("Verificá precio y email de facturación.", 400);
  if (center.mpPreapprovalId && center.mpStatus === "pending" && center.checkoutPlan === plan && center.checkoutCents === amount && validCheckoutUrl(center.checkoutUrl)) {
    return NextResponse.json({ success: true, checkoutUrl: center.checkoutUrl, reused: true });
  }
  if (center.mpPreapprovalId || center.checkoutState) return fail("Ya existe un contrato o solicitud. No se generará otro cobro hasta revisarlo.", 409);
  const claimed = await prisma.monitoringCenter.updateMany({
    where: { id, active: true, mpPreapprovalId: null, checkoutState: null, billingEmail: center.billingEmail,
      ...(plan === "MONTHLY" ? { monthlyCents: amount } : { annualCents: amount }) },
    data: { checkoutState: "CREATING", checkoutPlan: plan, checkoutCents: amount },
  });
  if (claimed.count !== 1) return fail("Otro pedido está en curso o cambió el precio.", 409);
  try {
    const response = await fetch("https://api.mercadopago.com/preapproval", {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(15000),
      body: JSON.stringify({ reason: `Alerta OTAM · ${center.name}`, external_reference: centerRef(id),
        payer_email: center.billingEmail, auto_recurring: recurringTerms(plan, amount),
        back_url: `${process.env.NEXT_PUBLIC_APP_URL || "https://www.alertaotamendi.com"}/admin/centros`, status: "pending" }),
    });
    const result = await response.json();
    const url = result.init_point || result.sandbox_init_point;
    if (!response.ok || !result.id || !validCheckoutUrl(url)) throw new Error("No confirmado por Mercado Pago.");
    await prisma.$transaction(async tx => {
      const updated = await tx.monitoringCenter.updateMany({ where: { id, checkoutState: "CREATING", mpPreapprovalId: null },
        data: { mpPreapprovalId: String(result.id), mpStatus: "pending", checkoutState: "CREATED", checkoutUrl: url } });
      if (updated.count !== 1) throw new Error("Solicitud en revisión.");
      await tx.monitoringCenterEvent.create({ data: { centerId: id, action: "CHECKOUT_CREATED", details: JSON.stringify({ username, plan, amountCents: amount }) } });
    });
    // No modificar el plan ni la vigencia hasta recibir un pago acreditado.
    return NextResponse.json({ success: true, checkoutUrl: url });
  } catch {
    await prisma.monitoringCenter.updateMany({ where: { id, checkoutState: "CREATING" }, data: { checkoutState: "REVIEW_REQUIRED" } });
    return fail("Mercado Pago no confirmó el enlace. La solicitud queda en revisión para evitar duplicados.", 502);
  }
}

async function resolveCenter(reference: unknown, preapprovalId: string) {
  const id = refId(reference);
  const center = id ? await prisma.monitoringCenter.findUnique({ where: { id } }) :
    preapprovalId ? await prisma.monitoringCenter.findUnique({ where: { mpPreapprovalId: preapprovalId } }) : null;
  if (!center && !id) return null;
  if (!center) return false;
  if (!center.mpPreapprovalId && ["CREATING", "REVIEW_REQUIRED"].includes(center.checkoutState ?? "")) throw new Error("Contrato aún sin confirmar; reintentar.");
  if (!center.mpPreapprovalId || center.mpPreapprovalId !== preapprovalId) return false;
  return center;
}
export async function handleCenterPreapproval(subscription: any, resourceId: string) {
  const id = String(subscription.id || resourceId);
  const center = await resolveCenter(subscription.external_reference, id);
  if (center === null) return false;
  if (!center) return true;
  // La autorización, pausa y cancelación del débito no cambian la vigencia ya abonada.
  const status = String(subscription.status || "").toLowerCase();
  if (status) await prisma.monitoringCenter.updateMany({ where: { id: center.id, mpPreapprovalId: id }, data: { mpStatus: status } });
  return true;
}

export async function handleCenterInvoice(invoice: any, resourceId: string) {
  const agreement = String(invoice.preapproval_id || "");
  const center = await resolveCenter(invoice.external_reference, agreement);
  if (center === null) return false;
  if (!center) return true;
  const invoiceId = String(invoice.id || resourceId);
  const plan = center.checkoutPlan;
  const { verified, status, paymentId, amount, date } = invoiceDecision(invoice, agreement, center.checkoutCents, plan);
  if (!invoiceId || !status) return true;
  await prisma.$transaction(async tx => {
    await tx.$queryRaw`SELECT id FROM "MonitoringCenter" WHERE id = ${center.id} FOR UPDATE`;
    const current = await tx.monitoringCenter.findUniqueOrThrow({ where: { id: center.id } });
    if (current.mpPreapprovalId !== agreement || current.checkoutCents !== center.checkoutCents || current.checkoutPlan !== plan) return;
    const reference = verified ? `mp-invoice:${invoiceId}` : `mp-review:${invoiceId}:${paymentId}:${status}`;
    if (await tx.monitoringCenterEvent.findUnique({ where: { centerId_reference: { centerId: center.id, reference } } })) return;
    const details = JSON.stringify({ invoiceId, paymentId, status, plan, amountCents: amount, currency: invoice.currency_id, debitDate: invoice.debit_date });
    if (verified) {
      // Anclar al período facturado, no al momento de recepción del webhook.
      // Un evento repetido o antiguo no puede ampliar artificialmente la vigencia.
      const paidUntil = extendLicense(null, plan === "ANNUAL" ? 12 : 1, date);
      const ends = current.subscriptionEndsAt && current.subscriptionEndsAt > paidUntil ? current.subscriptionEndsAt : paidUntil;
      await tx.monitoringCenter.update({ where: { id: center.id }, data: {
        subscriptionPlan: plan!, subscriptionStatus: "ACTIVE", subscriptionEndsAt: ends,
        mpLastPaymentAt: !current.mpLastPaymentAt || current.mpLastPaymentAt < date ? date : current.mpLastPaymentAt,
      } });
    }
    await tx.monitoringCenterEvent.create({ data: { centerId: center.id, action: verified ? "MP_PAYMENT_ACCREDITED" : "MP_PAYMENT_REVIEW", details, reference, amountCents: verified ? amount : null } });
  });
  return true;
}

export async function handleCenterPayment(payment: any, resourceId: string, token: string) {
  if (!refId(payment.external_reference)) return false;
  // Use invoice lookup, so both notification topics converge on the same ledger key.
  const response = await fetch(`https://api.mercadopago.com/authorized_payments/search?payment_id=${encodeURIComponent(resourceId)}`, {
    headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error("No se pudo consultar la factura asociada.");
  const data = await response.json();
  const invoice = Array.isArray(data.results) ? data.results.find((item: any) => String(item.payment?.id || "") === String(payment.id || resourceId)) : null;
  if (!invoice) throw new Error("Factura aún no disponible; reintentar.");
  await handleCenterInvoice({ ...invoice, external_reference: payment.external_reference }, String(invoice.id));
  return true;
}

// Consult canonical provider state; never clear a live or uncertain contract.
export async function reconcileCenterContract(id: number, action: string, suppliedId: unknown, username: string) {
  const token = process.env.MERCADOPAGO_ACCESS_TOKEN;
  if (!token) return fail("Mercado Pago no está configurado.", 503);
  const center = await prisma.monitoringCenter.findUnique({ where: { id } });
  if (!center) return fail("Centro inexistente.", 404);
  if (center.checkoutState === "CREATING") return fail("La solicitud aún se está procesando.", 409);
  const contractId = center.mpPreapprovalId || (typeof suppliedId === "string" ? suppliedId.trim() : "");
  if (!/^[a-zA-Z0-9_-]{5,100}$/.test(contractId) || !center.checkoutState) return fail("Ingresá el ID del contrato de Mercado Pago.", 400);
  try {
    const r = await fetch(`https://api.mercadopago.com/preapproval/${encodeURIComponent(contractId)}`, {
      headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(12000),
    });
    if (!r.ok) throw new Error("No se pudo verificar el contrato.");
    const contract = await r.json();
    if (String(contract.id) !== contractId || contract.external_reference !== centerRef(id)) return fail("El contrato no pertenece a este centro.", 409);
    const status = String(contract.status || "").toLowerCase();
    const cancelled = status === "cancelled" || status === "canceled";
    if (action === "release" && !cancelled) return fail("Solo se puede desvincular un contrato cancelado en Mercado Pago.", 409);
    if (action !== "release" && (exactCents(contract.auto_recurring?.transaction_amount) !== center.checkoutCents ||
      contract.auto_recurring?.currency_id !== "ARS" || Number(contract.auto_recurring?.frequency) !== (center.checkoutPlan === "ANNUAL" ? 12 : 1) ||
      contract.auto_recurring?.frequency_type !== "months")) return fail("El importe o la recurrencia no coincide. Revisá Mercado Pago.", 409);
    await prisma.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM "MonitoringCenter" WHERE id = ${id} FOR UPDATE`;
      const current = await tx.monitoringCenter.findUniqueOrThrow({ where: { id } });
      if (current.mpPreapprovalId !== center.mpPreapprovalId || current.checkoutState !== center.checkoutState) throw new Error("El contrato cambió.");
      await tx.monitoringCenter.update({ where: { id }, data: action === "release" ? {
        mpPreapprovalId: null, mpStatus: null, checkoutState: null, checkoutUrl: null, checkoutPlan: null, checkoutCents: null,
      } : {
        mpPreapprovalId: contractId, mpStatus: status, checkoutState: "CREATED",
        ...(validCheckoutUrl(contract.init_point) ? { checkoutUrl: contract.init_point } : {}),
      } });
      await tx.monitoringCenterEvent.create({ data: { centerId: id, action: action === "release" ? "MP_CONTRACT_RELEASED" : "MP_CONTRACT_CHECKED", details: JSON.stringify({ username, contractId, status }) } });
    });
    return NextResponse.json({ success: true });
  } catch { return fail("No se pudo confirmar el contrato. No se modificó la licencia.", 503); }
}
