import type { Metadata, Viewport } from "next";
import "./globals.css";
import InstalledAppViewport from "@/app/components/InstalledAppViewport";
import { brandMetadataIcons } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Alerta OTAM | Alertas y monitoreo inteligente para toda Argentina",
  description: "Plataforma nacional de alertas comunitarias con software de monitoreo para municipios, policía, bomberos y Defensa Civil, con estadísticas, análisis y alertas asistidas por IA.",
  applicationName: "Alerta OTAM",
  manifest: "/manifest.webmanifest",
  icons: brandMetadataIcons("siren"),
  appleWebApp: {
    capable: true,
    title: "Alerta OTAM",
    statusBarStyle: "black-translucent",
  },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  themeColor: "#020617",
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="es-AR">
      <body><InstalledAppViewport />{children}</body>
    </html>
  );
}
