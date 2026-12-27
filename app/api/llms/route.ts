import { z } from "zod";
import { getFolder, getSourceById, listSources } from "@/lib/db";
import { endpoint, Problem } from "@/lib/http";
import { buildLlmsFullTxt, buildLlmsTxt } from "@/lib/llms";
import type { Source } from "@/lib/schema";

const uuid = z.uuid();

export function GET(req: Request) {
  return endpoint(async () => {
    const params = new URL(req.url).searchParams;
    const folderId = params.get("folder") || undefined;
    const full = params.get("full") === "1";

    let heading = "ContextPack Library";
    if (folderId) {
      if (!uuid.safeParse(folderId).success) throw new Problem(400, "Invalid folder ID.");
      const folder = getFolder(folderId);
      if (!folder) throw new Problem(404, "Folder not found.");
      heading = folder.name;
    }

    const entries = listSources(folderId);
    if (!full) {
      return new Response(buildLlmsTxt(heading, entries), {
        headers: {
          "Content-Type": "text/plain; charset=utf-8",
          "Content-Disposition": 'attachment; filename="llms.txt"',
          "Cache-Control": "no-store",
        },
      });
    }

    const sources = entries
      .map(e => getSourceById(e.id))
      .filter((s): s is Source => Boolean(s));
    return new Response(buildLlmsFullTxt(heading, sources), {
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": 'attachment; filename="llms-full.txt"',
        "Cache-Control": "no-store",
      },
    });
  });
}
