import type { Code, Heading } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { toMarkdown } from "mdast-util-to-markdown";
import { visit } from "unist-util-visit";
import type { Entry } from "./schema";

export function withoutFrontmatter(markdown: string) {
  return markdown.replace(/^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, "");
}

function headingText(node: Heading): string {
  const parts: string[] = [];
  visit(node, child => {
    if ("value" in child && typeof child.value === "string") parts.push(child.value);
  });
  return parts.join("");
}

export function extractSection(markdown: string, heading: string): string {
  const query = heading.trim().toLowerCase();
  if (!query) return "";
  const body = withoutFrontmatter(markdown);
  const children = fromMarkdown(body).children;
  for (let i = 0; i < children.length; i++) {
    const node = children[i];
    if (node.type !== "heading") continue;
    if (!headingText(node).toLowerCase().includes(query)) continue;
    const start = node.position?.start.offset ?? 0;
    let end = body.length;
    for (let j = i + 1; j < children.length; j++) {
      const next = children[j];
      if (next.type === "heading" && next.depth <= node.depth) {
        end = next.position?.start.offset ?? end;
        break;
      }
    }
    return body.slice(start, end).trimEnd();
  }
  return "";
}

// Parse Markdown structure so nested fences, tilde fences and backticks inside code survive.
export function codePreview(markdown: string) {
  const body = withoutFrontmatter(markdown);
  const blocks: Code[] = [];
  const preview: (Heading | Code)[] = [];
  let heading: Heading | undefined;
  visit(fromMarkdown(body), node => {
    if (node.type === "heading") heading = node;
    if (node.type !== "code") return;
    const start = node.position?.start.offset;
    if (start === undefined || !/^(?:```|~~~)/.test(body.slice(start, start + 3))) return;
    if (heading) preview.push(heading);
    heading = undefined;
    blocks.push(node);
    preview.push(node);
  });
  const render = (children: (Heading | Code)[]) =>
    children.length ? toMarkdown({ type: "root", children }, { fences: true }).trimEnd() : "";
  return { preview: render(preview), blocks: render(blocks) };
}

const number = new Intl.NumberFormat("en-US");
export function tokenLabel({ raw_tokens: raw, cleaned_tokens: clean }: Pick<Entry, "raw_tokens" | "cleaned_tokens">) {
  if (!raw) return `≈${number.format(clean)} tokens`;
  const delta = Math.round(100 * (clean - raw) / raw);
  return `${number.format(raw)} → ${number.format(clean)} tokens (${delta > 0 ? "+" : ""}${delta}%)`;
}

import { truncate } from "./tokens";

export function sliceSource(
  markdown: string,
  opts: { section?: string; codeOnly?: boolean; skipFrontmatter?: boolean; maxTokens?: number }
): string {
  let content = markdown;
  if (opts.section) {
    const matched = extractSection(content, opts.section);
    if (!matched) return "";
    content = matched;
  }
  if (opts.codeOnly) {
    content = codePreview(content).preview;
  } else if (opts.skipFrontmatter && !opts.section) {
    content = withoutFrontmatter(content);
  }
  return truncate(content, opts.maxTokens);
}

export const clients = ["Cursor", "Claude Code", "Streamable HTTP"] as const;
export type Client = typeof clients[number];

export function mcpConfig(client: Client, origin: string, key: string) {
  const server = {
    ...(client === "Claude Code" ? { type: "http" } : {}),
    url: new URL("/api/mcp", origin).href,
    headers: { Authorization: "Bearer " + key },
  };
  const config = client === "Streamable HTTP" ? server : { mcpServers: { contextpack: server } };
  return JSON.stringify(config, null, 2);
}
