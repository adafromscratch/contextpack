import { z } from "zod";
import { compile } from "@/lib/compile";
import { body, checkLocalOrigin, endpoint, Problem } from "@/lib/http";
import { format } from "@/lib/schema";

export const maxDuration = 60;
const uuid = z.uuid();
const compileInput = z.strictObject({ format });

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    const { format: target } = await body(req, compileInput);
    const skill = await compile(id, target);
    return new Response(skill.content, {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${target}"`,
      },
    });
  });
}
