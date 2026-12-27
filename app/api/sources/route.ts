import { listSources } from "@/lib/db";
import { endpoint } from "@/lib/http";

export function GET(req: Request) {
  return endpoint(async () => {
    const folder = new URL(req.url).searchParams.get("folder") || undefined;
    return Response.json(listSources(folder), { headers: { "Cache-Control": "no-store" } });
  });
}
