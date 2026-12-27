import { z } from "zod";
import { deleteSource, getFolder, getSourceById, updateSource } from "@/lib/db";
import { body, checkLocalOrigin, endpoint, Problem } from "@/lib/http";
import { previewBudgets } from "@/lib/tokens";

const uuid = z.uuid();
const patchInput = z
  .strictObject({
    title: z.string().trim().min(1).max(300).optional(),
    folder_id: z.uuid().nullable().optional(),
  })
  .refine(d => d.title !== undefined || d.folder_id !== undefined, "Provide title or folder_id.");

export function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    const source = getSourceById(id);
    if (!source) throw new Problem(404, "Source not found.");
    if (new URL(req.url).searchParams.get("full") === "1") {
      return Response.json(source, { headers: { "Cache-Control": "no-store" } });
    }
    return Response.json(previewBudgets(source.markdown_content), { headers: { "Cache-Control": "no-store" } });
  });
}

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    const patch = await body(req, patchInput);
    if (patch.folder_id && !getFolder(patch.folder_id)) {
      throw new Problem(404, "Folder not found.");
    }
    const updated = updateSource(id, patch);
    if (!updated) throw new Problem(404, "Source not found.");
    return Response.json(updated);
  });
}

export function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    if (!deleteSource(id)) throw new Problem(404, "Source not found.");
    return new Response(null, { status: 204 });
  });
}
