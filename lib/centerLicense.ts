import { coversZones, type CenterZone } from "./centerZones.mjs";
import { subscriptionHasAccess, type SubscriptionLike } from "./subscription";

export type CenterLicense = {
  id: number; name: string; active: boolean; subscriptionPlan: string;
  subscriptionStatus: string; subscriptionEndsAt: Date | string | null; zones: CenterZone[];
};
export const centerLicenseInclude = { center: { select: {
  id: true, name: true, active: true, subscriptionPlan: true, subscriptionStatus: true,
  subscriptionEndsAt: true, zones: true,
} } } as const;
export type LicenseUser = SubscriptionLike & { archivedAt?: Date | string | null; centerId?: number | null; center?: CenterLicense | null; zones?: CenterZone[] };
export function centerHasAccess(center: CenterLicense, now = new Date()) {
  if (!center.active || center.subscriptionStatus !== "ACTIVE" || !center.zones.length) return false;
  if (center.subscriptionPlan === "COURTESY") return !center.subscriptionEndsAt || new Date(center.subscriptionEndsAt).getTime() > now.getTime();
  if (!["TRIAL", "MONTHLY", "ANNUAL"].includes(center.subscriptionPlan)) return false;
  return Boolean(center.subscriptionEndsAt && new Date(center.subscriptionEndsAt).getTime() > now.getTime());
}
export function monitoringHasAccess(user: LicenseUser, now = new Date()) {
  if (!user.active || user.archivedAt) return false;
  if (!user.centerId) return subscriptionHasAccess(user, now);
  if (!user.center || user.center.id !== user.centerId || user.role === "ADMIN") return false;
  return centerHasAccess(user.center, now) && coversZones(user.center.zones, user.zones ?? []);
}
export function eligibleForCenter(user: LicenseUser & {
  mpPreapprovalId?: string | null; mpPlanId?: string | null; mpStatus?: string | null;
  mpLastPaymentId?: string | null; mpLastPaymentAt?: Date | string | null; customCheckoutState?: string | null;
  customCheckoutUrl?: string | null; subscriptionAutoRenew?: boolean | null;
}) {
  return Boolean(user.active && !user.archivedAt && user.role !== "ADMIN" && !user.centerId &&
    ["COURTESY", "TRIAL"].includes(user.subscriptionPlan ?? "") && user.subscriptionStatus === "ACTIVE" &&
    !user.subscriptionAutoRenew && !user.mpPreapprovalId && !user.mpPlanId && !user.mpStatus &&
    !user.mpLastPaymentId && !user.mpLastPaymentAt && !user.customCheckoutState && !user.customCheckoutUrl);
}
export function extendLicense(endsAt: Date | string | null, months: number, now = new Date()) {
  const base = endsAt && new Date(endsAt).getTime() > now.getTime() ? new Date(endsAt) : new Date(now);
  const day = base.getUTCDate();
  base.setUTCDate(1);
  base.setUTCMonth(base.getUTCMonth() + months);
  const lastDay = new Date(base.getTime());
  lastDay.setUTCMonth(lastDay.getUTCMonth() + 1, 0);
  base.setUTCDate(Math.min(day, lastDay.getUTCDate()));
  return base;
}
