import { Readability } from "@mozilla/readability";
import { createDocument } from "@mixmark-io/domino";
import TurndownService from "turndown";
import type { Mode } from "./schema";
import { Problem } from "./http";

export function youtubeId(url: URL) {
  const host = url.hostname.replace(/^(www\.|m\.|music\.)/, "");
  if (!["youtu.be", "youtube.com", "youtube-nocookie.com"].includes(host)) return null;
  const [, route, video] = url.pathname.split("/");
  const id = host === "youtu.be" ? route : route === "watch" ? url.searchParams.get("v")
    : ["shorts", "embed", "live"].includes(route) ? video : null;
  if (!id || !/^[\w-]{11}$/.test(id)) throw new Problem(400, "Use a YouTube video URL.");
  return id;
}

const inline = (text: string) => text.replace(/\s+/g, " ").trim();

// Save language hints before Readability removes syntax-highlighting classes.
function prepareCode(doc: Document) {
  for (const pre of Array.from(doc.querySelectorAll("pre"))) {
    const code = pre.querySelector("code");
    const classes = [code?.className, pre.className].join(" ");
    const classHint = /(?:^|\s)(?:lang(?:uage)?-|brush:\s*)([\w+#.-]+)/i.exec(classes)?.[1];
    const valid = /^[\w+#.-]{1,32}$/;
    const hint = [code?.getAttribute("data-language"), pre.getAttribute("data-language"), classHint]
      .find(value => value && valid.test(value));
    const label = pre.previousElementSibling;
    const text = label?.textContent?.trim() ?? "";
    const isLabel = label?.matches(".example-header,.language-name,.code-block-header") ||
      label?.querySelector(".language-name") || (text === hint && label?.matches("span,div,p"));
    const language = hint || (isLabel ? text : "");
    if (!valid.test(language)) {
      pre.removeAttribute("data-language");
      continue;
    }
    pre.setAttribute("data-language", language);
    if (isLabel && text.toLowerCase() === language.toLowerCase()) label?.remove();
  }
}

function removeEmptyHeadings(root: Element) {
  // Look across section wrappers, keeping parent headings that introduce subsections.
  const walker = root.ownerDocument.createTreeWalker(root, 1 | 4); // elements and text
  const empty: Element[] = [];
  let pending: Element | undefined;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    if (/^H[1-6]$/.test(node.nodeName)) {
      if (pending && pending.tagName >= node.nodeName) empty.push(pending);
      pending = node as Element;
    } else if (pending && node.nodeType === 3 && node.textContent?.trim() && !pending.contains(node)) {
      pending = undefined;
    }
  }
  if (pending) empty.push(pending);
  for (const heading of empty) heading.remove();
}

export function codeBlock(node: Element) {
  const code = node.querySelector("code") ?? node;
  const value = (code.textContent ?? "").trimEnd();
  if (!value.trim()) return "";
  const language = node.getAttribute("data-language") ?? "";
  let length = 3;
  for (const match of value.matchAll(/`+/g)) length = Math.max(length, match[0].length + 1);
  const fence = "`".repeat(length);
  return fence + language + "\n" + value + "\n" + fence;
}

// Readability iterates tag collections. Domino provides indexed access only.
const tags = createDocument().getElementsByTagName("*");
const collection = Object.getPrototypeOf(tags);
if (collection !== Object.prototype && !(Symbol.iterator in collection)) {
  Object.defineProperty(collection, Symbol.iterator, { value: Array.prototype.values });
}

export function article(html: string, url: string, mode: Mode) {
  const doc = createDocument(html);
  for (const node of Array.from(doc.querySelectorAll("nav,footer,aside,script,style,form,iframe,img,svg,noscript,button"))) {
    node.remove();
  }
  prepareCode(doc);
  const main = doc.querySelector("article,main");
  const input = doc.cloneNode(true) as Document;
  const base = doc.querySelector("base[href]")?.getAttribute("href");
  const baseURI = base && URL.canParse(base, url) ? new URL(base, url).href : url;
  // Domino's baseURI getter is unimplemented. Use the final URL after redirects.
  Object.defineProperties(input, {
    documentURI: { value: url },
    baseURI: { value: baseURI },
  });
  const parsed = new Readability(input, { maxElemsToParse: 30000 }).parse();
  const title = parsed?.title || main?.querySelector("h1")?.textContent || doc.title || new URL(url).hostname;
  const root = doc.createElement("article");
  root.innerHTML = parsed?.content || main?.innerHTML || "";
  const page = new URL(url);
  page.hash = "";
  // Short articles can fall back to the original DOM, bypassing Readability's URL cleanup.
  for (const link of Array.from(root.querySelectorAll("a[href]"))) {
    const href = link.getAttribute("href") ?? "";
    const target = URL.canParse(href, baseURI) ? new URL(href, baseURI) : null;
    const heading = link.closest("h1,h2,h3,h4,h5,h6");
    if (heading && target?.hash && target.href.split("#")[0] === page.href &&
        (target.hash === "#" + heading.id || link.textContent === heading.textContent)) {
      link.removeAttribute("href");
    } else if (target && ["https:", "http:", "mailto:"].includes(target.protocol)) {
      link.setAttribute("href", target.href);
    } else link.removeAttribute("href");
  }
  const summary = inline(parsed?.excerpt || root.querySelector("p")?.textContent || title);
  if (mode === "code_only") {
    const blocks = Array.from((main ?? doc).querySelectorAll("pre"), codeBlock).filter(Boolean);
    return { title, summary, content: blocks.join("\n\n") };
  }

  const converter = new TurndownService({ headingStyle: "atx", codeBlockStyle: "fenced", bulletListMarker: "-" });
  converter.addRule("pre", { filter: "pre", replacement: (_, node) => "\n\n" + codeBlock(node as Element) + "\n\n" });
  if (mode === "compact") {
    converter.addRule("linkText", { filter: "a", replacement: text => text });
    for (const node of Array.from(root.querySelectorAll("figure,details"))) {
      if (!node.querySelector("pre")) node.remove();
    }
  }
  removeEmptyHeadings(root);
  return { title, summary, content: converter.turndown(root.innerHTML).trim() };
}

const sentences = new Intl.Segmenter("en", { granularity: "sentence" });

function excerpt(text: string) {
  const clean = inline(text).toWellFormed();
  if (clean.length <= 280) return clean;
  let end = 0;
  for (const { index, segment } of sentences.segment(clean)) {
    const next = index + segment.trimEnd().length;
    if (next > 280) break;
    end = next;
  }
  if (end) return clean.slice(0, end);
  const prefix = clean.slice(0, 279);
  const space = prefix.lastIndexOf(" ");
  return (space > 0 ? prefix.slice(0, space) : prefix.replace(/[\uD800-\uDBFF]$/, "")) + "…";
}

export function transcript(lines: string[], mode: Mode) {
  if (mode === "code_only") throw new Problem(422, "Transcripts have no code blocks. Use Full or Compact.");
  const fragment = createDocument().createElement("div");
  const captions: string[] = [];
  for (const raw of lines) {
    fragment.innerHTML = raw;
    const line = inline(fragment.textContent ?? "");
    if (!line || (mode === "compact" && /^\[[^\]]+\]$/.test(line))) continue;
    captions.push(line);
  }

  // Caption boundaries often occur mid-sentence. Reassemble before grouping.
  const text = captions.join(" ");
  const limit = mode === "compact" ? 900 : 500;
  const parts: string[] = [];
  let paragraph = "";
  for (const { segment } of sentences.segment(text)) {
    if (paragraph && paragraph.length + segment.trimEnd().length > limit) {
      parts.push(paragraph.trimEnd());
      paragraph = "";
    }
    paragraph += segment;
    // Auto-generated captions may have no punctuation at all.
    while (paragraph.length > limit) {
      const split = paragraph.lastIndexOf(" ", limit);
      if (split < 1) break;
      parts.push(paragraph.slice(0, split));
      paragraph = paragraph.slice(split + 1);
    }
  }
  if (paragraph) parts.push(paragraph.trimEnd());
  return parts.join("\n\n");
}

export function formatTimestamp(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  return hours > 0 ? `[${hours}:${pad(minutes)}:${pad(secs)}]` : `[${pad(minutes)}:${pad(secs)}]`;
}

export function transcriptWithTimestamps(segments: { text: string; offset?: number }[], mode: Mode): string {
  if (mode === "code_only") throw new Problem(422, "Transcripts have no code blocks. Use Full or Compact.");
  const fragment = createDocument().createElement("div");
  const captions: string[] = [];
  const spans: { start: number; offset?: number }[] = [];
  let cursor = 0;
  for (const seg of segments) {
    fragment.innerHTML = seg.text;
    const line = inline(fragment.textContent ?? "");
    if (!line || (mode === "compact" && /^\[[^\]]+\]$/.test(line))) continue;
    spans.push({ start: cursor, offset: seg.offset });
    captions.push(line);
    cursor += line.length + 1;
  }

  const offsetAt = (pos: number): number | undefined => {
    let found: number | undefined;
    for (const span of spans) {
      if (span.start > pos) break;
      if (span.offset !== undefined) found = span.offset;
    }
    return found;
  };

  const text = captions.join(" ");
  const limit = mode === "compact" ? 900 : 500;
  const parts: { text: string; offset?: number }[] = [];
  let paragraph = "";
  let paraStart = 0;
  for (const { index, segment } of sentences.segment(text)) {
    if (paragraph && paragraph.length + segment.trimEnd().length > limit) {
      parts.push({ text: paragraph.trimEnd(), offset: offsetAt(paraStart) });
      paragraph = "";
    }
    if (!paragraph) paraStart = index;
    paragraph += segment;
    while (paragraph.length > limit) {
      const split = paragraph.lastIndexOf(" ", limit);
      if (split < 1) break;
      parts.push({ text: paragraph.slice(0, split), offset: offsetAt(paraStart) });
      paragraph = paragraph.slice(split + 1);
      paraStart += split + 1;
    }
  }
  if (paragraph) parts.push({ text: paragraph.trimEnd(), offset: offsetAt(paraStart) });

  let lastMarked: number | undefined;
  return parts.map((part, i) => {
    if (part.offset === undefined) return part.text;
    if (mode === "full" || i === 0 || lastMarked === undefined || part.offset - lastMarked >= 60) {
      lastMarked = part.offset;
      return `${formatTimestamp(part.offset)} ${part.text}`;
    }
    return part.text;
  }).join("\n\n");
}

export function pack(input: { title: string; summary: string; content: string }, url: string,
  type: "web" | "youtube", mode: Mode) {
  const title = inline(input.title).slice(0, 300).toWellFormed();
  const summary = excerpt(input.summary);
  const tags = [new URL(url).hostname.replace(/^www\./, ""), type];
  const fields = { title, url, type, mode, summary, tags };
  const yaml = Object.entries(fields).map(([k, v]) => k + ": " + JSON.stringify(v)).join("\n");
  if (!input.content.trim()) throw new Problem(422, mode === "code_only"
    ? "No code blocks found. Try Full mode." : "No readable content found.");
  const markdown = "---\n" + yaml + "\n---\n\n" + input.content.trim() + "\n";
  if (Buffer.byteLength(markdown) > 250_000) throw new Problem(413, "Source too long. Try Compact mode.");
  return { title, summary, markdown };
}
