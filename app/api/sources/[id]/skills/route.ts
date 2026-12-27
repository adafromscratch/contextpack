import { z } from "zod";
import { listCompiledSkills } from "@/lib/db";
import { endpoint, Problem } from "@/lib/http";

const uuid = z.uuid();

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    return Response.json(listCompiledSkills(id), { headers: { "Cache-Control": "no-store" } });
  });
}
