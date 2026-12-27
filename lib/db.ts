import { mkdirSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import type { CompiledSkill, Entry, Folder, Format, Mode, Source } from "./schema";

let instance: DatabaseSync | undefined;

export function dbPath() {
  return process.env.CONTEXTPACK_DB || join(homedir(), ".contextpack", "contextpack.db");
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS folders (
      id TEXT PRIMARY KEY,
      name TEXT NOT NULL UNIQUE CHECK (length(trim(name)) BETWEEN 1 AND 80),
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sources (
      id TEXT PRIMARY KEY,
      folder_id TEXT REFERENCES folders(id) ON DELETE SET NULL,
      url TEXT NOT NULL,
      title TEXT NOT NULL,
      source_type TEXT NOT NULL CHECK (source_type IN ('web', 'youtube', 'markdown', 'pdf')),
      markdown_content TEXT NOT NULL,
      summary TEXT NOT NULL,
      mode TEXT NOT NULL CHECK (mode IN ('full', 'compact', 'code_only')),
      raw_tokens INTEGER CHECK (raw_tokens IS NULL OR raw_tokens > 0),
      cleaned_tokens INTEGER NOT NULL CHECK (cleaned_tokens >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_sources_created ON sources (created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_sources_url ON sources (url);
    CREATE INDEX IF NOT EXISTS idx_sources_folder ON sources (folder_id);

    CREATE VIRTUAL TABLE IF NOT EXISTS sources_fts USING fts5(
      title,
      summary,
      markdown_content,
      content='sources',
      content_rowid='rowid',
      tokenize='porter unicode61'
    );

    CREATE TRIGGER IF NOT EXISTS sources_ai AFTER INSERT ON sources BEGIN
      INSERT INTO sources_fts(rowid, title, summary, markdown_content)
      VALUES (new.rowid, new.title, new.summary, new.markdown_content);
    END;

    CREATE TRIGGER IF NOT EXISTS sources_ad AFTER DELETE ON sources BEGIN
      INSERT INTO sources_fts(sources_fts, rowid, title, summary, markdown_content)
      VALUES ('delete', old.rowid, old.title, old.summary, old.markdown_content);
    END;

    CREATE TRIGGER IF NOT EXISTS sources_au AFTER UPDATE ON sources BEGIN
      INSERT INTO sources_fts(sources_fts, rowid, title, summary, markdown_content)
      VALUES ('delete', old.rowid, old.title, old.summary, old.markdown_content);
      INSERT INTO sources_fts(rowid, title, summary, markdown_content)
      VALUES (new.rowid, new.title, new.summary, new.markdown_content);
    END;

    CREATE TABLE IF NOT EXISTS compiled_skills (
      id TEXT PRIMARY KEY,
      source_id TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE,
      format TEXT NOT NULL CHECK (format IN ('SKILL.md', 'rules.mdc', 'CLAUDE.md', 'AGENTS.md', '.cursorrules')),
      content TEXT NOT NULL,
      token_count INTEGER NOT NULL CHECK (token_count >= 0),
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL,
      UNIQUE (source_id, format)
    );
  `);
}

export function getDb(): DatabaseSync {
  if (instance) return instance;
  const target = dbPath();
  if (target !== ":memory:") {
    mkdirSync(dirname(target), { recursive: true });
  }
  const db = new DatabaseSync(target);
  initSchema(db);
  instance = db;
  return db;
}

export function resetDbForTest(db?: DatabaseSync) {
  if (instance && instance !== db) {
    try { instance.close(); } catch {}
  }
  instance = db;
}

export function openMemoryDb(): DatabaseSync {
  const db = new DatabaseSync(":memory:");
  initSchema(db);
  return db;
}

function plain<T>(row: T | undefined): T | undefined {
  return row ? ({ ...row } as T) : undefined;
}

function plainAll<T>(rows: T[]): T[] {
  return rows.map(r => ({ ...r }) as T);
}

// Folders
export function listFolders(): Folder[] {
  return plainAll(getDb().prepare("SELECT id, name FROM folders ORDER BY name ASC").all() as Folder[]);
}

export function getFolder(idOrName: string): Folder | undefined {
  return plain(
    getDb()
      .prepare("SELECT id, name FROM folders WHERE id = ? OR name = ? LIMIT 1")
      .get(idOrName, idOrName) as Folder | undefined
  );
}

export function createFolder(name: string): Folder {
  const id = randomUUID();
  const now = new Date().toISOString();
  getDb().prepare("INSERT INTO folders (id, name, created_at) VALUES (?, ?, ?)").run(id, name.trim(), now);
  return { id, name: name.trim() };
}

export function renameFolder(id: string, name: string): Folder | undefined {
  const result = getDb().prepare("UPDATE folders SET name = ? WHERE id = ?").run(name.trim(), id);
  if (!result.changes) return undefined;
  return { id, name: name.trim() };
}

export function deleteFolder(id: string): boolean {
  return Number(getDb().prepare("DELETE FROM folders WHERE id = ?").run(id).changes) > 0;
}

// Sources
const entryCols = "id, folder_id, url, title, source_type, summary, mode, created_at, updated_at, raw_tokens, cleaned_tokens";

export function listSources(folderId?: string): Entry[] {
  if (folderId) {
    return plainAll(
      getDb()
        .prepare(`SELECT ${entryCols} FROM sources WHERE folder_id = ? ORDER BY created_at DESC, id ASC`)
        .all(folderId) as Entry[]
    );
  }
  return plainAll(
    getDb()
      .prepare(`SELECT ${entryCols} FROM sources ORDER BY created_at DESC, id ASC`)
      .all() as Entry[]
  );
}

export function getSourceById(id: string): Source | undefined {
  return plain(
    getDb()
      .prepare(`SELECT ${entryCols}, markdown_content FROM sources WHERE id = ? LIMIT 1`)
      .get(id) as Source | undefined
  );
}

export function findSourceByUrl(url: string): Source | undefined {
  return plain(
    getDb()
      .prepare(`SELECT ${entryCols}, markdown_content FROM sources WHERE url = ? ORDER BY created_at DESC LIMIT 1`)
      .get(url) as Source | undefined
  );
}

export function saveSource(input: {
  id?: string;
  folder_id: string | null;
  url: string;
  title: string;
  source_type: Source["source_type"];
  markdown_content: string;
  summary: string;
  mode: Mode;
  raw_tokens: number | null;
  cleaned_tokens: number;
}): Source {
  const now = new Date().toISOString();
  if (input.id) {
    getDb()
      .prepare(
        `UPDATE sources
         SET folder_id = ?, url = ?, title = ?, source_type = ?, markdown_content = ?,
             summary = ?, mode = ?, raw_tokens = ?, cleaned_tokens = ?, updated_at = ?
         WHERE id = ?`
      )
      .run(
        input.folder_id,
        input.url,
        input.title,
        input.source_type,
        input.markdown_content,
        input.summary,
        input.mode,
        input.raw_tokens,
        input.cleaned_tokens,
        now,
        input.id
      );
    return getSourceById(input.id)!;
  }
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO sources (id, folder_id, url, title, source_type, markdown_content, summary, mode, raw_tokens, cleaned_tokens, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      id,
      input.folder_id,
      input.url,
      input.title,
      input.source_type,
      input.markdown_content,
      input.summary,
      input.mode,
      input.raw_tokens,
      input.cleaned_tokens,
      now,
      now
    );
  return getSourceById(id)!;
}

export function updateSource(
  id: string,
  patch: { title?: string; folder_id?: string | null }
): Entry | undefined {
  const current = getSourceById(id);
  if (!current) return undefined;
  const title = patch.title !== undefined ? patch.title.trim() : current.title;
  const folderId = patch.folder_id !== undefined ? patch.folder_id : current.folder_id;
  const now = new Date().toISOString();
  getDb()
    .prepare("UPDATE sources SET title = ?, folder_id = ?, updated_at = ? WHERE id = ?")
    .run(title, folderId, now, id);
  const updated = plain(
    getDb()
      .prepare(`SELECT ${entryCols} FROM sources WHERE id = ?`)
      .get(id) as Entry | undefined
  );
  return updated;
}

export function deleteSource(id: string): boolean {
  return Number(getDb().prepare("DELETE FROM sources WHERE id = ?").run(id).changes) > 0;
}

export function listSourcesInFolderWithContent(folderId: string): { id: string; title: string; markdown_content: string }[] {
  return plainAll(
    getDb()
      .prepare("SELECT id, title, markdown_content FROM sources WHERE folder_id = ? ORDER BY created_at DESC")
      .all(folderId) as { id: string; title: string; markdown_content: string }[]
  );
}

function toFtsQuery(raw: string): string {
  const terms = raw
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 20);
  return terms.map(t => `"${t}"*`).join(" AND ");
}

export function searchSources(
  query: string,
  opts?: { limit?: number; folderId?: string; sourceType?: Source["source_type"] }
): Entry[] {
  const fts = toFtsQuery(query);
  if (!fts) return [];
  const limit = Math.min(Math.max(opts?.limit ?? 20, 1), 50);
  const where: string[] = ["sources_fts MATCH ?"];
  const params: (string | number)[] = [fts];
  if (opts?.folderId) {
    where.push("s.folder_id = ?");
    params.push(opts.folderId);
  }
  if (opts?.sourceType) {
    where.push("s.source_type = ?");
    params.push(opts.sourceType);
  }
  params.push(limit);
  return plainAll(
    getDb()
      .prepare(
        `SELECT ${entryCols.split(",").map(c => "s." + c.trim()).join(", ")}
         FROM sources_fts
         JOIN sources s ON s.rowid = sources_fts.rowid
         WHERE ${where.join(" AND ")}
         ORDER BY bm25(sources_fts, 10.0, 4.0, 1.0), s.created_at DESC
         LIMIT ?`
      )
      .all(...params) as Entry[]
  );
}

// Compiled skills
export function listCompiledSkills(sourceId: string): CompiledSkill[] {
  return plainAll(
    getDb()
      .prepare(
        "SELECT id, source_id, format, content, token_count, created_at, updated_at FROM compiled_skills WHERE source_id = ? ORDER BY format ASC"
      )
      .all(sourceId) as CompiledSkill[]
  );
}

export function upsertCompiledSkill(input: {
  source_id: string;
  format: Format;
  content: string;
  token_count: number;
}): CompiledSkill {
  const now = new Date().toISOString();
  const id = randomUUID();
  getDb()
    .prepare(
      `INSERT INTO compiled_skills (id, source_id, format, content, token_count, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(source_id, format) DO UPDATE SET
         content = excluded.content,
         token_count = excluded.token_count,
         updated_at = excluded.updated_at`
    )
    .run(id, input.source_id, input.format, input.content, input.token_count, now, now);
  return plain(
    getDb()
      .prepare(
        "SELECT id, source_id, format, content, token_count, created_at, updated_at FROM compiled_skills WHERE source_id = ? AND format = ?"
      )
      .get(input.source_id, input.format) as CompiledSkill
  )!;
}
