import { z } from "zod";
import { searchSources } from "@/lib/db";
import { endpoint, Problem } from "@/lib/http";

const uuid = z.uuid();

export function GET(req: Request) {
  return endpoint(async () => {
    const url = new URL(req.url);
    const q = (url.searchParams.get("q")?.trim() ?? "").slice(0, 500);
    const folderId = url.searchParams.get("folder") || undefined;
    if (folderId && !uuid.safeParse(folderId).success) {
      throw new Problem(400, "Invalid folder ID.");
    }
    if (!q) return Response.json([]);
    return Response.json(searchSources(q, { folderId, limit: 30 }), { headers: { "Cache-Control": "no-store" } });
  });
}
