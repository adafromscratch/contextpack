<div align="center">

# ContextPack

**Turn web articles and YouTube transcripts into token-measured Markdown for Cursor & Claude Code.**

Local-first · Built-in SQLite + FTS5 · 4-tool `stdio` MCP server · Zero login, zero credits

[![License: MIT](https://img.shields.io/badge/License-MIT-3b82f6?style=for-the-badge)](LICENSE)
[![Node >=22.13](https://img.shields.io/badge/Node-%3E%3D22.13-339933?style=for-the-badge&logo=node.js&logoColor=white)](package.json)
[![SQLite FTS5](https://img.shields.io/badge/SQLite-FTS5-003B57?style=for-the-badge&logo=sqlite&logoColor=white)](#architecture)
[![MCP Ready](https://img.shields.io/badge/MCP-stdio%20%2B%20HTTP-10b981?style=for-the-badge)](#mcp-setup-cursor--claude-code)
[![YouTube](https://img.shields.io/badge/YouTube-%40adafromscratch-FF0000?style=for-the-badge&logo=youtube&logoColor=white)](https://www.youtube.com/@adafromscratch)

<br />

<img src="docs/hero.jpg" alt="ContextPack workflow: HTML and video trimmed through a prism into SKILL.md and Markdown over MCP" width="100%" />

<br /><br />

<img src="docs/app.png" alt="ContextPack local-first desktop workspace showing token savings, SQLite FTS5 guide, and Agent Preview" width="100%" />

</div>

---

## Why this exists

Most coding agents lose context in two places:

1. **Raw inputs:** Pasting full web pages or noisy YouTube captions burns thousands of tokens on navbars, ads, HTML tags, and filler.
2. **Turn-0 MCP tax:** Bloated global MCP servers inject massive tool schemas before you even type a prompt.

**ContextPack** fixes both locally:

- Strips web pages and YouTube captions into clean Markdown with YAML frontmatter.
- Records exact **`o200k_base` token counts** (original vs. saved Markdown) on every capture.
- Serves your library over a **4-tool MCP server** (`search_sources`, `get_source`, `save_url`, `list_folders`) with `section`, `code_only`, `skip_frontmatter`, and `max_tokens` slicing — so agents fetch only the exact slice they need.
- Stores everything in a single portable file: **`~/.contextpack/contextpack.db`** (via built-in `node:sqlite` + FTS5, zero native addons).

---

## Quickstart (30 seconds)

Requires **Node.js `>=22.13`**.

```sh
git clone https://github.com/adafromscratch/contextpack.git
cd contextpack
npm install
npm run dev
```

Open **http://localhost:3000**. No sign-in, no Supabase, no Stripe, no API keys required to capture, search, inspect token budgets, or export.

---

## MCP Setup (Cursor / Claude Code)

### Option 1: `stdio` (recommended — no open port, no key)

Add to your project's `.mcp.json` (Claude Code) or `~/.cursor/mcp.json` (Cursor):

```json
{
  "mcpServers": {
    "contextpack": {
      "command": "node",
      "args": ["--import", "tsx", "/ABSOLUTE/PATH/TO/contextpack/bin/cli.ts", "mcp"]
    }
  }
}
```

### Option 2: Streamable HTTP

While `npm run dev` or `npm start` is running:

```json
{
  "mcpServers": {
    "contextpack": {
      "url": "http://localhost:3000/api/mcp"
    }
  }
}
```

*(Set `MCP_TOKEN` in `.env.local` if you ever expose `/api/mcp` beyond localhost.)*

### MCP Tools

| Tool | What it does |
| --- | --- |
| `search_sources(query, limit?, folder?, source_type?)` | BM25-ranked FTS5 full-text search across title, summary, and Markdown body. |
| `get_source(id, max_tokens?, skip_frontmatter?, code_only?, section?)` | Returns full Markdown, a single matched heading section, or fenced code blocks — truncated safely to `o200k_base` tokens. |
| `save_url(url, folder?, recapture?)` | Captures an article or YouTube transcript straight into local SQLite. |
| `list_folders()` | Lists local folders (`id`, `name`). |

---

## CLI

```sh
npm run cli -- capture https://example.org/docs --mode compact
npm run cli -- list
npm run cli -- search "migrations"
npm run cli -- get <id> --section "Usage" --max-tokens 512
npm run cli -- get <id> --code-only
npm run cli -- export-llms --folder Docs > llms.txt
npm run cli -- export-llms --full --folder Docs > llms-full.txt
npm run cli -- mcp
```

---

## Optional: Compile Rules with Any LLM

Click **Compile** on any source to generate concise (< 800 tokens) rule files for **`SKILL.md`**, Cursor **`rules.mdc`**, **`CLAUDE.md`**, **`AGENTS.md`**, or **`.cursorrules`** — saved in SQLite and writable straight to your repo or Obsidian vault.

Copy `.env.example` to `.env.local` and pick any provider:

```env
# Ollama (100% offline)
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=
LLM_MODEL=llama3.1

# LM Studio, OpenAI, OpenRouter, Groq, DeepSeek, Gemini (OpenAI-compatible)
# LLM_BASE_URL=https://api.openai.com/v1
# LLM_API_KEY=sk-...
# LLM_MODEL=gpt-4.1-mini

# Or native Anthropic
# ANTHROPIC_API_KEY=sk-ant-...
```

---

## Features at a Glance

- **Zero-friction capture:** Web articles (`full` / `compact` / `code_only`), YouTube transcripts (English-first with timestamps & default-language fallback), and offline **Paste MD** import.
- **Duplicate detection + Re-capture:** Flags already-saved URLs and updates existing entries in place.
- **Agent Preview:** Inspect exact `128 / 512 / 1024` token MCP prefixes and `Code Only` output before feeding an agent.
- **Direct disk export:** Write Markdown or compiled skills straight to a project repo or Obsidian vault (with path-traversal protection).
- **Keyboard-first UI:** Monochrome workspace (Radix UI + Tailwind v4), `⌘K` command palette (`cmdk`), `/` search, collapsible sidebar, and toast feedback (`sonner`).
- **Folder ZIP & `llms.txt` export:** Stream a folder as `.zip`, or download a lightweight `llms.txt` index / concatenated `llms-full.txt` directly from any folder or `⌘K`.

---

## Architecture

```text
~/.contextpack/contextpack.db   # Portable SQLite DB + FTS5 triggers
bin/cli.ts                      # CLI & stdio MCP entrypoint
lib/
  db.ts                         # node:sqlite + FTS5 + compiled_skills
  capture.ts                    # URL capture, duplicate check, raw MD paste
  markdown.ts                   # Readability + Domino + Turndown + YT timestamps
  tokens.ts                     # Exact o200k_base counting & Unicode-safe truncation
  preview.ts                    # codePreview + AST extractSection
  compile.ts                    # Provider-agnostic rule compiler
  mcp.ts                        # 4-tool MCP server (stdio + Streamable HTTP)
  disk.ts                       # Safe disk export to repo / vault
  public-web.ts                 # SSRF-safe HTTP fetch with pinned public DNS
```

---

## Configuration

| Variable | Default | Purpose |
| --- | --- | --- |
| `CONTEXTPACK_DB` | `~/.contextpack/contextpack.db` | Custom SQLite database path |
| `CONTEXTPACK_EXPORT_DIR` | `~/.contextpack/exports` | Default folder for **Save to Disk** |
| `MCP_TOKEN` | *(unset)* | Optional bearer token for `/api/mcp` |
| `LLM_BASE_URL` | *(unset)* | Any OpenAI-compatible base URL |
| `LLM_API_KEY` | *(unset)* | API key (leave empty for Ollama / LM Studio) |
| `LLM_MODEL` | *(auto)* | Model name for rule compilation |
| `ANTHROPIC_API_KEY` | *(unset)* | Native Anthropic Messages API key |

---

## Development

```sh
npm run typecheck
npm test
npm run build
```

---

## License

[MIT](LICENSE) · Built by [Ada from Scratch](https://www.youtube.com/@adafromscratch)
