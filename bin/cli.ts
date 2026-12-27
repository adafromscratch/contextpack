#!/usr/bin/env node
import { capture } from "../lib/capture";
import { getFolder, getSourceById, listSources, searchSources } from "../lib/db";
import { serveStdio } from "../lib/mcp";
import { buildLlmsFullTxt, buildLlmsTxt } from "../lib/llms";
import { codePreview, extractSection, tokenLabel, withoutFrontmatter } from "../lib/preview";
import { mode } from "../lib/schema";
import { truncate } from "../lib/tokens";

function flag(args: string[], name: string): string | undefined {
  const idx = args.indexOf(name);
  if (idx === -1 || idx + 1 >= args.length) return undefined;
  return args[idx + 1];
}

function usage() {
  console.log(`contextpack — local-first Markdown context packer & MCP server

Commands:
  capture <url> [--mode full|compact|code_only] [--folder <name|id>] [--recapture]
  list [--folder <name|id>]
  search <query> [--limit <n>] [--folder <name|id>]
  get <id> [--section <heading>] [--code-only] [--skip-frontmatter] [--max-tokens <n>]
  export-llms [--full] [--folder <name|id>]
  mcp                     Run MCP server over stdio (for Cursor / Claude Code)
`);
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") {
    usage();
    return;
  }

  if (cmd === "mcp") {
    await serveStdio();
    return;
  }

  if (cmd === "capture") {
    const url = rest.find(a => !a.startsWith("-"));
    if (!url) throw new Error("Missing URL. Usage: contextpack capture <url>");
    const rawMode = flag(rest, "--mode") ?? "full";
    const parsedMode = mode.parse(rawMode);
    const folderArg = flag(rest, "--folder");
    const folder = folderArg ? getFolder(folderArg) : undefined;
    if (folderArg && !folder) throw new Error(`Folder not found: ${folderArg}`);
    const { source, duplicate } = await capture({
      url,
      mode: parsedMode,
      folderId: folder?.id,
      recapture: rest.includes("--recapture"),
    });
    console.log(`${duplicate ? "Updated" : "Captured"}: ${source.title}`);
    console.log(`ID: ${source.id}`);
    console.log(`Tokens: ${tokenLabel(source)}`);
    return;
  }

  if (cmd === "list") {
    const folderArg = flag(rest, "--folder");
    const folder = folderArg ? getFolder(folderArg) : undefined;
    if (folderArg && !folder) throw new Error(`Folder not found: ${folderArg}`);
    const rows = listSources(folder?.id);
    if (!rows.length) {
      console.log("No sources yet.");
      return;
    }
    for (const row of rows) {
      console.log(`${row.id}  ${row.title}  (${tokenLabel(row)})`);
    }
    return;
  }

  if (cmd === "search") {
    const query = rest.filter((a, i) => !a.startsWith("-") && (i === 0 || !["--limit", "--folder"].includes(rest[i - 1]))).join(" ");
    if (!query) throw new Error("Missing query. Usage: contextpack search <query>");
    const folderArg = flag(rest, "--folder");
    const folder = folderArg ? getFolder(folderArg) : undefined;
    if (folderArg && !folder) throw new Error(`Folder not found: ${folderArg}`);
    const limit = Number(flag(rest, "--limit") ?? 10);
    const rows = searchSources(query, { limit: Number.isFinite(limit) ? limit : 10, folderId: folder?.id });
    if (!rows.length) {
      console.log("No matching sources.");
      return;
    }
    for (const row of rows) {
      console.log(`${row.id}  ${row.title}  (${tokenLabel(row)})`);
    }
    return;
  }

  if (cmd === "get") {
    const id = rest.find(a => !a.startsWith("-"));
    if (!id) throw new Error("Missing source ID. Usage: contextpack get <id>");
    const source = getSourceById(id);
    if (!source) throw new Error(`Source not found: ${id}`);
    let content = source.markdown_content;
    const section = flag(rest, "--section");
    if (section) {
      const matched = extractSection(content, section);
      if (!matched) throw new Error(`Section not found: ${section}`);
      content = matched;
    }
    if (rest.includes("--code-only")) {
      content = codePreview(content).preview;
    } else if (rest.includes("--skip-frontmatter") && !section) {
      content = withoutFrontmatter(content);
    }
    const maxTokensArg = flag(rest, "--max-tokens");
    const maxTokens = maxTokensArg ? Number(maxTokensArg) : undefined;
    process.stdout.write(truncate(content, maxTokens && Number.isFinite(maxTokens) ? maxTokens : undefined) + "\n");
    return;
  }

  if (cmd === "export-llms") {
    const folderArg = flag(rest, "--folder");
    const folder = folderArg ? getFolder(folderArg) : undefined;
    if (folderArg && !folder) throw new Error(`Folder not found: ${folderArg}`);
    const heading = folder ? folder.name : "ContextPack Library";
    const entries = listSources(folder?.id);
    if (rest.includes("--full")) {
      const fullSources = entries.map(e => getSourceById(e.id)).filter((s): s is NonNullable<typeof s> => Boolean(s));
      process.stdout.write(buildLlmsFullTxt(heading, fullSources));
    } else {
      process.stdout.write(buildLlmsTxt(heading, entries));
    }
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

main().catch(error => {
  console.error((error as Error).message);
  process.exit(1);
});
