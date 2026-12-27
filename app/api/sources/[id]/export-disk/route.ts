import { z } from "zod";
import { getSourceById, listCompiledSkills } from "@/lib/db";
import { defaultExportDir, suggestMarkdownPath, suggestSkillPath, writeFileToDisk } from "@/lib/disk";
import { body, checkLocalOrigin, endpoint, Problem } from "@/lib/http";
import { format } from "@/lib/schema";

const uuid = z.uuid();
const input = z.strictObject({
  baseDir: z.string().trim().max(500).optional(),
  kind: z.enum(["markdown", "skill"]),
  format: format.optional(),
});

export function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  return endpoint(async () => {
    checkLocalOrigin(req);
    const { id } = await params;
    if (!uuid.safeParse(id).success) throw new Problem(400, "Invalid source ID.");
    const source = getSourceById(id);
    if (!source) throw new Problem(404, "Source not found.");
    const parsed = await body(req, input);

    if (parsed.kind === "skill") {
      if (!parsed.format) throw new Problem(400, "Provide skill format.");
      const skill = listCompiledSkills(id).find(s => s.format === parsed.format);
      if (!skill) throw new Problem(404, `No compiled ${parsed.format} saved yet.`);
      const saved = writeFileToDisk({
        baseDir: parsed.baseDir || defaultExportDir(),
        fileName: suggestSkillPath(parsed.format, source.title),
        content: skill.content,
      });
      return Response.json(saved);
    }

    const saved = writeFileToDisk({
      baseDir: parsed.baseDir || defaultExportDir(),
      fileName: suggestMarkdownPath(source.title),
      content: source.markdown_content,
    });
    return Response.json(saved);
  });
}
