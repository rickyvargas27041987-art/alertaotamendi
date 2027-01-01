import { brandIcon } from "@/lib/brand";
import { installationLocality } from "@/lib/localInstallation";

// Retain the old installation URL for existing shortcuts.
export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!installationLocality((await params).id)) return new Response("Localidad inválida", { status: 404 });
  const size = Number(new URL(request.url).searchParams.get("size") || 512);
  if (size !== 180 && size !== 192 && size !== 512) return new Response("Tamaño inválido", { status: 400 });
  return new Response(null, {
    status: 307,
    headers: { Location: brandIcon("siren", size), "Cache-Control": "no-cache" },
  });
}
