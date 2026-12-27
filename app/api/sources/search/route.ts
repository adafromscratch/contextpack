import { searchSources } from "@/lib/db";
import { endpoint } from "@/lib/http";

export function GET(req: Request) {
  return endpoint(async () => {
    const url = new URL(req.url);
    const q = url.searchParams.get("q")?.trim() ?? "";
    const folderId = url.searchParams.get("folder") || undefined;
    if (!q) return Response.json([]);
    return Response.json(searchSources(q, { folderId, limit: 30 }), { headers: { "Cache-Control": "no-store" } });
  });
}
