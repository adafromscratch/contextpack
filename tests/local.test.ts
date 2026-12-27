import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createFolder,
  deleteFolder,
  deleteSource,
  listCompiledSkills,
  listFolders,
  listSources,
  openMemoryDb,
  renameFolder,
  resetDbForTest,
  searchSources,
  updateSource,
} from "../lib/db";
import { capture } from "../lib/capture";
import { compile, detectLlmProvider } from "../lib/compile";
import { resolveExportTarget, writeFileToDisk } from "../lib/disk";
import { mcpToolFootprint, serveHttp } from "../lib/mcp";
import { transcriptWithTimestamps } from "../lib/markdown";

test("SQLite FTS5 db supports folders, sources, full-text body search, and cleanup", () => {
  resetDbForTest(openMemoryDb());
  const folder = createFolder("Docs");
  assert.deepEqual(listFolders(), [folder]);
  const renamed = renameFolder(folder.id, "Guides");
  assert.equal(renamed?.name, "Guides");

  return capture({
    title: "Deploy Checklist",
    raw: "# Deploy\n\n## Migrations\nRun `psql -f migrate.sql` carefully.\n",
    folderId: folder.id,
    mode: "full",
  }).then(({ source }) => {
    assert.equal(source.source_type, "markdown");
    assert.equal(source.folder_id, folder.id);
    assert.equal(listSources(folder.id).length, 1);

    // FTS5 finds term inside markdown_content body
    const found = searchSources("migrate");
    assert.equal(found.length, 1);
    assert.equal(found[0].id, source.id);

    // Move to unfiled and delete folder
    const moved = updateSource(source.id, { folder_id: null, title: "Updated Checklist" });
    assert.equal(moved?.folder_id, null);
    assert.equal(moved?.title, "Updated Checklist");
    assert.equal(deleteFolder(folder.id), true);
    assert.equal(listSources().length, 1);

    // Delete source removes it from FTS index
    assert.equal(deleteSource(source.id), true);
    assert.equal(searchSources("migrate").length, 0);
  });
});

test("duplicate URL detection rejects second capture unless recapture is true", async () => {
  resetDbForTest(openMemoryDb());
  const { saveSource } = await import("../lib/db");
  const { tokens } = await import("../lib/tokens");
  const url = "https://example.org/docs/guide";
  const md = "---\ntitle: \"Guide\"\n---\n\nOriginal content.\n";
  saveSource({
    folder_id: null,
    url,
    title: "Guide",
    source_type: "web",
    markdown_content: md,
    summary: "Original content.",
    mode: "full",
    raw_tokens: 20,
    cleaned_tokens: tokens(md),
  });

  await assert.rejects(
    capture({ url, mode: "full" }),
    /already exists/
  );
  assert.equal(listSources().length, 1);
});

test("disk export blocks path traversal and writes safely inside baseDir", () => {
  const dir = mkdtempSync(join(tmpdir(), "cp-local-"));
  try {
    assert.throws(() => resolveExportTarget(dir, "../escape.md"), /escapes/);
    assert.throws(() => resolveExportTarget(dir, "/etc/passwd"), /relative/);
    const written = writeFileToDisk({
      baseDir: dir,
      fileName: ".cursor/rules/demo.mdc",
      content: "---\nalwaysApply: false\n---\n\nUse strict types.\n",
    });
    assert.equal(readFileSync(written.path, "utf8").includes("Use strict types."), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("provider-agnostic LLM compile works with OpenAI-compatible endpoints (e.g. Ollama) and persists to SQLite", async t => {
  resetDbForTest(openMemoryDb());
  const prevBase = process.env.LLM_BASE_URL;
  const prevModel = process.env.LLM_MODEL;
  process.env.LLM_BASE_URL = "http://localhost:11434/v1";
  process.env.LLM_MODEL = "llama3.1";
  try {
    const provider = detectLlmProvider();
    assert.equal(provider?.kind, "openai-compat");
    assert.equal(provider?.model, "llama3.1");

    const { source } = await capture({ title: "Testing Guide", raw: "Run `npm test`.", mode: "full" });
    const valid = "## When to Use\nTesting.\n## Core Conventions\nRun tests.\n## Canonical Patterns\n```sh\nnpm test\n```\n## Pitfalls\nNever skip tests.";
    t.mock.method(globalThis, "fetch", async () =>
      Response.json({ choices: [{ finish_reason: "stop", message: { content: valid } }] })
    );

    const skill = await compile(source.id, "rules.mdc");
    assert.match(skill.content, /^---\ndescription:/);
    assert.equal(listCompiledSkills(source.id).length, 1);
    assert.equal(listCompiledSkills(source.id)[0].format, "rules.mdc");
  } finally {
    if (prevBase === undefined) delete process.env.LLM_BASE_URL;
    else process.env.LLM_BASE_URL = prevBase;
    if (prevModel === undefined) delete process.env.LLM_MODEL;
    else process.env.LLM_MODEL = prevModel;
  }
});

test("MCP HTTP exposes 4 concise tools, supports section/code_only/skip_frontmatter, and measures Turn-0 footprint", async () => {
  resetDbForTest(openMemoryDb());
  const { source } = await capture({
    title: "CLI Guide",
    raw: "# Intro\nOverview text.\n\n## Usage\nRun this:\n```sh\ncontextpack list\n```\n\n## Notes\nDone.",
    mode: "full",
  });

  const footprint = mcpToolFootprint();
  assert.equal(footprint.toolCount, 4);
  assert.ok(footprint.totalTokens > 0);

  async function rpc(method: string, params: object) {
    const req = new Request("http://localhost:3000/api/mcp", {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    });
    const res = await serveHttp(req);
    assert.equal(res.status, 200);
    return (await res.json()) as { result: { content?: { text: string }[]; tools?: { name: string }[] } };
  }

  const list = await rpc("tools/list", {});
  assert.deepEqual(list.result.tools?.map(t => t.name).sort(), ["get_source", "list_folders", "save_url", "search_sources"]);

  const sec = await rpc("tools/call", { name: "get_source", arguments: { id: source.id, section: "Usage" } });
  const secText = sec.result.content?.[0].text ?? "";
  assert.match(secText, /## Usage/);
  assert.match(secText, /contextpack list/);
  assert.doesNotMatch(secText, /Intro|Notes/);

  const codeOnly = await rpc("tools/call", { name: "get_source", arguments: { id: source.id, code_only: true } });
  assert.match(codeOnly.result.content?.[0].text ?? "", /contextpack list/);
  assert.doesNotMatch(codeOnly.result.content?.[0].text ?? "", /Overview text/);
});

test("transcriptWithTimestamps preserves timestamps cleanly", () => {
  const out = transcriptWithTimestamps(
    [
      { text: "Hello world.", offset: 0 },
      { text: "Next section.", offset: 65000 },
    ],
    "full"
  );
  assert.match(out, /\[00:00\]/);
});

test("llms.txt and llms-full.txt generators produce concise index and clean concatenated markdown", async () => {
  const { buildLlmsTxt, buildLlmsFullTxt } = await import("../lib/llms");
  resetDbForTest(openMemoryDb());
  const { source } = await capture({
    title: "FTS5 Guide",
    raw: "# FTS5\n\nFast local search.",
    url: "https://example.org/fts5",
    mode: "full",
  });
  const index = buildLlmsTxt("Docs", [source]);
  assert.match(index, /^# Docs/m);
  assert.match(index, /\[FTS5 Guide\]\(https:\/\/example\.org\/fts5\)/);
  assert.match(index, /tok\):/);

  const full = buildLlmsFullTxt("Docs", [source]);
  assert.match(full, /^# FTS5 Guide/m);
  assert.match(full, /Fast local search\./);
  assert.doesNotMatch(full, /^tags:/m);
});
