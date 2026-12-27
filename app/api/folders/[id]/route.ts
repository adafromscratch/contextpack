import { z } from "zod";
import { deleteFolder, renameFolder } from "@/lib/db";
import { body, checkLocalOrigin, endpoint, Problem } from "@/lib/http";
import { folderName } from "@/lib/schema";

const patchInput = z.strictObject({ name: folderName });
const uuid = z.uuid();

export function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid folder ID.");
    const { name } = await body(req, patchInput);
    const updated = renameFolder(id, name);
    if (!updated) throw new Problem(404, "Folder not found.");
    return Response.json(updated);
  });
}

export function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid folder ID.");
    if (!deleteFolder(id)) throw new Problem(404, "Folder not found.");
    return new Response(null, { status: 204 });
  });
}
