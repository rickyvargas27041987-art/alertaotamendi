import { monitoringHasAccess, type LicenseUser } from "./centerLicense";

export type RetirableUser = LicenseUser & {
  id: number; username: string;
  mpPreapprovalId?: string | null; mpPlanId?: string | null; mpStatus?: string | null;
  customCheckoutState?: string | null; customCheckoutUrl?: string | null;
  mpLastPaymentId?: string | null; mpLastPaymentAt?: Date | string | null;
};
export function retirementBlock(user: RetirableUser, actorId: number | null | undefined, now = new Date()) {
  if (String(user.role).toUpperCase() === "ADMIN" || user.id === actorId) return "El superadministrador y tu propia cuenta están protegidos.";
  if (user.archivedAt) return "La cuenta ya está archivada.";
  if (monitoringHasAccess(user, now)) return "Suspendé la cuenta o esperá a que finalice su acceso antes de eliminarla.";
  if (user.mpPreapprovalId || user.mpPlanId || user.mpStatus || user.customCheckoutState || user.customCheckoutUrl) {
    return "Hay un contrato o solicitud individual de Mercado Pago. Revisalo y resolvelo antes de retirar la cuenta.";
  }
  return null;
}
export function retirementDisposition(user: RetirableUser, related: Record<string, number>) {
  return user.centerId || user.mpLastPaymentId || user.mpLastPaymentAt || Object.values(related).some(n => n > 0)
    ? "archived" : "deleted";
}
