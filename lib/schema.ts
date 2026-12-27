import { z } from "zod";

export const mode = z.enum(["full", "compact", "code_only"]);
export const format = z.enum(["SKILL.md", "rules.mdc", "CLAUDE.md", "AGENTS.md", ".cursorrules"]);
export const folderName = z.string().trim().min(1).max(80);
export const webUrl = z.string().trim().max(2048).url().refine(value => {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && !url.port;
}, "Use a public HTTP or HTTPS URL with a standard port.");

export const urlCaptureInput = z.strictObject({
  url: webUrl,
  folderId: z.uuid().nullable().optional(),
  mode: mode.default("full"),
  recapture: z.boolean().optional(),
});

export const rawCaptureInput = z.strictObject({
  raw: z.string().trim().min(1).max(250_000),
  title: z.string().trim().min(1).max(300),
  url: webUrl.optional(),
  folderId: z.uuid().nullable().optional(),
  mode: mode.default("full"),
});

export const captureInput = z.union([urlCaptureInput, rawCaptureInput]);

export const source = z.object({
  id: z.uuid(),
  folder_id: z.uuid().nullable(),
  url: z.string(),
  title: z.string(),
  source_type: z.enum(["web", "youtube", "markdown", "pdf"]),
  markdown_content: z.string(),
  summary: z.string(),
  mode,
  created_at: z.string(),
  updated_at: z.string().optional(),
  raw_tokens: z.int().positive().nullable(),
  cleaned_tokens: z.int().nonnegative(),
});

export type Mode = z.infer<typeof mode>;
export type Format = z.infer<typeof format>;
export type Source = z.infer<typeof source>;
export type Entry = Omit<Source, "markdown_content">;
export type Folder = { id: string; name: string };
export type CompiledSkill = {
  id: string;
  source_id: string;
  format: Format;
  content: string;
  token_count: number;
  created_at: string;
  updated_at: string;
};

export const budgets = [128, 512, 1024] as const;
export type Budget = typeof budgets[number];
