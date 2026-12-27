import { z } from "zod";
import { safeName, zipNotes } from "@/lib/archive";
import { getFolder, listSourcesInFolderWithContent } from "@/lib/db";
import { endpoint, Problem } from "@/lib/http";

const uuid = z.uuid();

export function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid folder ID.");
    const folder = getFolder(id);
    if (!folder) throw new Problem(404, "Folder not found.");
    const rows = listSourcesInFolderWithContent(id);
    const notes = async function* () {
      for (const row of rows) yield row;
    };
    const chunks: Buffer[] = [];
    for await (const chunk of zipNotes(notes())) {
      chunks.push(chunk);
    }
    const archive = Buffer.concat(chunks);
    const safe = safeName(folder.name);
    return new Response(new Uint8Array(archive), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": `attachment; filename="${safe}.zip"`,
        "Cache-Control": "no-store",
      },
    });
  });
}
