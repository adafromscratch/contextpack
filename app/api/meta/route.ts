import { detectLlmProvider } from "@/lib/compile";
import { dbPath } from "@/lib/db";
import { defaultExportDir } from "@/lib/disk";
import { endpoint } from "@/lib/http";
import { mcpToolFootprint } from "@/lib/mcp";

export function GET() {
  return endpoint(async () => {
    const provider = detectLlmProvider();
    return Response.json({
      dbPath: dbPath(),
      exportDir: defaultExportDir(),
      llm: provider ? { kind: provider.kind, model: provider.model } : null,
      mcpFootprint: mcpToolFootprint(),
      projectDir: process.cwd(),
    });
  });
}
