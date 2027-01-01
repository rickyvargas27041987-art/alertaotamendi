import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Home from "@/app/page";
import { brandMetadataIcons } from "@/lib/brand";
import { installationLocality, installationName } from "@/lib/localInstallation";

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ abrir?: string }>;
};

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const locality = installationLocality(id);
  if (!locality) return {};
  const name = installationName(locality.nombre);
  return {
    title: name,
    applicationName: name,
    description: `${name} · Red comunitaria Alerta OTAM`,
    manifest: `/instalar/${id}/manifest.webmanifest`,
    appleWebApp: { capable: true, title: name, statusBarStyle: "black-translucent" },
    icons: brandMetadataIcons("siren"),
  };
}

export default async function LocalInstallPage({ params }: Props) {
  const { id } = await params;
  const locality = installationLocality(id);
  if (!locality) notFound();
  // Keep previously installed shortcuts and their manifest scope; no new locality selector.
  return <Home />;
}
