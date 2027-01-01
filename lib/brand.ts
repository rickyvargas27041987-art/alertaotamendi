export const BRAND_NAME = "Alerta OTAM";
export const MONITOR_NAME = "Alerta OTAM · Centro de Monitoreo";

export const brandIcon = (kind: "siren" | "monitor", size: 32 | 180 | 192 | 512, maskable = false) =>
  `/icons/otam-${kind}-v1-${maskable ? "maskable-" : ""}${size}.png`;

export function brandMetadataIcons(kind: "siren" | "monitor") {
  return {
    icon: [{ url: brandIcon(kind, 32), sizes: "32x32", type: "image/png" }, { url: brandIcon(kind, 192), sizes: "192x192", type: "image/png" }],
    shortcut: [brandIcon(kind, 32)],
    apple: [{ url: brandIcon(kind, 180), sizes: "180x180", type: "image/png" }],
  };
}

export function brandManifestIcons(kind: "siren" | "monitor") {
  return ([192, 512] as const).flatMap((size) => [
    { src: brandIcon(kind, size), sizes: `${size}x${size}`, type: "image/png", purpose: "any" as const },
    { src: brandIcon(kind, size, true), sizes: `${size}x${size}`, type: "image/png", purpose: "maskable" as const },
  ]);
}
