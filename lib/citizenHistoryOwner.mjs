import { createHmac, randomBytes } from "node:crypto";
export function installationHistoryKey(installationId, secret) {
  if (!secret) throw new Error("Missing history signing secret");
  if (typeof installationId !== "string" || !/^[a-zA-Z0-9_-]{16,128}$/.test(installationId)) return null;
  return createHmac("sha256",secret).update("citizen-history:" + installationId).digest("hex");
}
export function newGuestHistoryKey(installationId, secret) {
  return installationHistoryKey(installationId, secret) ?? randomBytes(32).toString("hex");
}
