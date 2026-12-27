import { existsSync, mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { Problem } from "./http";

export function defaultExportDir() {
  return process.env.CONTEXTPACK_EXPORT_DIR || join(homedir(), ".contextpack", "exports");
}

function safeName(title: string) {
  const cleaned = title
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, " ")
    .replace(/\s+/g, "-")
    .replace(/^[.-]+|[.-]+$/g, "")
    .slice(0, 80);
  if (!cleaned || cleaned === "." || cleaned === "..") return "source";
  return cleaned;
}

export function resolveExportTarget(baseDir: string, relativeFile: string): string {
  const root = resolve(baseDir);
  if (isAbsolute(relativeFile)) throw new Problem(400, "Use a relative filename.");
  const target = resolve(root, relativeFile);
  const rel = relative(root, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) {
    throw new Problem(400, "Export path escapes target directory.");
  }
  return target;
}

export function writeFileToDisk(opts: {
  baseDir?: string;
  fileName: string;
  content: string;
}): { path: string; bytes: number } {
  const root = opts.baseDir?.trim() || defaultExportDir();
  const target = resolveExportTarget(root, opts.fileName);
  const parent = dirname(target);
  mkdirSync(parent, { recursive: true });
  // Guard against symlinks inside baseDir escaping outside the target directory.
  const realRoot = realpathSync(resolve(root));
  const realParent = realpathSync(parent);
  const relParent = relative(realRoot, realParent);
  if (relParent.startsWith("..") || isAbsolute(relParent)) {
    throw new Problem(400, "Export directory resolves outside target root.");
  }
  if (existsSync(target)) {
    const realTarget = realpathSync(target);
    const relTarget = relative(realRoot, realTarget);
    if (relTarget.startsWith("..") || isAbsolute(relTarget)) {
      throw new Problem(400, "Target file is a symlink escaping target root.");
    }
  }
  writeFileSync(target, opts.content, "utf8");
  return { path: target, bytes: Buffer.byteLength(opts.content, "utf8") };
}

export function suggestSkillPath(format: string, title: string): string {
  const slug = safeName(title).toLowerCase();
  if (format === "SKILL.md") return `.claude/skills/${slug}/SKILL.md`;
  if (format === "rules.mdc") return `.cursor/rules/${slug}.mdc`;
  if (format === "CLAUDE.md") return "CLAUDE.md";
  if (format === "AGENTS.md") return "AGENTS.md";
  return ".cursorrules";
}

export function suggestMarkdownPath(title: string): string {
  return `${safeName(title)}.md`;
}
