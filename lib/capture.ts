import { YoutubeTranscript, YoutubeTranscriptNotAvailableLanguageError } from "youtube-transcript";
import type { z } from "zod";
import { findSourceByUrl, getFolder, saveSource } from "./db";
import { Problem } from "./http";
import { article, pack, transcriptWithTimestamps, youtubeId } from "./markdown";
import { tokens } from "./tokens";
import { fetchArticle } from "./public-web";
import type { captureInput, Mode, Source } from "./schema";

async function video(id: string, mode: Mode) {
  const signal = AbortSignal.timeout(20_000);
  const url = "https://www.youtube.com/watch?v=" + id;
  const safeFetch: typeof fetch = (input, init) =>
    fetch(input, { ...init, signal, redirect: "error", cache: "no-store" });
  const getTranscript = async () => {
    try {
      return await YoutubeTranscript.fetchTranscript(id, { lang: "en", fetch: safeFetch });
    } catch (error) {
      if (error instanceof YoutubeTranscriptNotAvailableLanguageError) {
        return YoutubeTranscript.fetchTranscript(id, { fetch: safeFetch });
      }
      throw error;
    }
  };
  try {
    const [segments, metadata] = await Promise.all([
      getTranscript(),
      fetch("https://www.youtube.com/oembed?format=json&url=" + encodeURIComponent(url), {
        signal,
        redirect: "error",
        cache: "no-store",
      })
        .then(async r => (r.ok ? ((await r.json()) as { title?: string }).title : null))
        .catch(() => null),
    ]);
    const content = transcriptWithTimestamps(segments, mode);
    const raw = segments.map(s => s.text).join("\n");
    return { title: metadata || "YouTube · " + id, summary: content, content, raw };
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem(422, "No accessible transcript found for this video.");
  }
}

export async function capture(input: z.infer<typeof captureInput>): Promise<{ source: Source; duplicate?: boolean }> {
  if (input.folderId && !getFolder(input.folderId)) {
    throw new Problem(404, "Folder not found.");
  }

  // Raw Markdown paste / local file import (zero network)
  if ("raw" in input) {
    const url = input.url || "local://paste";
    const summary = input.raw.slice(0, 280).replace(/\s+/g, " ").trim();
    const fields = {
      title: input.title.trim().slice(0, 300),
      url,
      type: "markdown",
      mode: input.mode,
      summary,
      tags: ["local"],
    };
    const yaml = Object.entries(fields)
      .map(([k, v]) => k + ": " + JSON.stringify(v))
      .join("\n");
    const markdown = input.raw.startsWith("---\n")
      ? input.raw.trim() + "\n"
      : "---\n" + yaml + "\n---\n\n" + input.raw.trim() + "\n";
    if (Buffer.byteLength(markdown) > 250_000) {
      throw new Problem(413, "Markdown content exceeds 250 KB limit.");
    }
    const saved = saveSource({
      folder_id: input.folderId ?? null,
      url,
      title: fields.title,
      source_type: "markdown",
      markdown_content: markdown,
      summary,
      mode: input.mode,
      raw_tokens: tokens(input.raw),
      cleaned_tokens: tokens(markdown),
    });
    return { source: saved };
  }

  // Duplicate URL detection (return 409 unless recapture: true)
  const existing = findSourceByUrl(input.url);
  if (existing && !input.recapture) {
    throw new Problem(409, "URL already exists in your library. Use Re-capture to update it.");
  }

  const id = youtubeId(new URL(input.url));
  const type = id ? "youtube" : "web";
  if (id && input.mode === "code_only") {
    throw new Problem(422, "Transcripts have no code blocks. Use Full or Compact.");
  }

  const result = id
    ? await video(id, input.mode)
    : await fetchArticle(input.url).then(page => ({
        ...article(page.html, page.url, input.mode),
        raw: page.html,
      }));
  const { title, summary, markdown } = pack(result, input.url, type, input.mode);

  const saved = saveSource({
    id: existing?.id,
    folder_id: input.folderId !== undefined ? input.folderId : existing?.folder_id ?? null,
    url: input.url,
    title,
    source_type: type,
    markdown_content: markdown,
    summary,
    mode: input.mode,
    raw_tokens: tokens(result.raw),
    cleaned_tokens: tokens(markdown),
  });
  return { source: saved, duplicate: Boolean(existing) };
}
