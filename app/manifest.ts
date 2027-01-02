import type { MetadataRoute } from "next";
import { brandManifestIcons } from "@/lib/brand";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Alerta OTAM",
    short_name: "Alerta OTAM",
    description:
      "Plataforma de alertas comunitarias y monitoreo inteligente",
    start_url: "/",
    scope: "/",
    display: "standalone",
    background_color: "#020617",
    theme_color: "#020617",
    orientation: "portrait",
    lang: "es-AR",
    icons: brandManifestIcons("siren"),
  };
}
