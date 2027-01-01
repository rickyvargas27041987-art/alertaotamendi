import type { MetadataRoute } from "next";
import { BRAND_NAME, brandManifestIcons } from "@/lib/brand";
import { localidadesArgentina } from "@/app/data/localidadesArgentina";

export function installationLocality(id: string) {
  return localidadesArgentina.find((item) => item.id === id) ?? null;
}

export function installationName(name: string) {
  return name === "Comandante Nicanor Otamendi" ? BRAND_NAME : `${BRAND_NAME} · ${name}`;
}

export function localManifest(id: string): MetadataRoute.Manifest | null {
  const locality = installationLocality(id);
  if (!locality) return null;
  const name = installationName(locality.nombre);
  const base = `/instalar/${id}`;
  return {
    id: base,
    name,
    short_name: BRAND_NAME,
    description: `${name} · Red comunitaria Alerta OTAM`,
    start_url: `${base}?abrir=1`,
    scope: "/",
    display: "standalone",
    background_color: "#020617",
    theme_color: "#ef4444",
    orientation: "portrait",
    lang: "es-AR",
    icons: brandManifestIcons("siren"),
  };
}
