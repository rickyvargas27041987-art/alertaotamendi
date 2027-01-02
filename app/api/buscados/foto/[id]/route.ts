import { prisma } from "@/lib/prisma";
import { liveSearch, noStore } from "@/lib/communitySearchServer";
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(id)) return new Response(null, { status: 404, headers: noStore });
  try {
    const row = await prisma.communitySearch.findFirst({ where: { id, ...liveSearch() }, select: { photo: true } });
    if (!row) return new Response(null, { status: 404, headers: noStore });
    return new Response(new Uint8Array(row.photo), { headers: { ...noStore, "Content-Type": "image/jpeg", "X-Content-Type-Options": "nosniff" } });
  } catch { return new Response(null, { status: 503, headers: noStore }); }
}
