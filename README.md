# ContextPack (Local)

**Local-first Markdown context packer & MCP server for Cursor and Claude Code.**

Zero login. Zero Supabase. Zero Stripe. Zero credits. One portable SQLite file (`~/.contextpack/contextpack.db` with FTS5).

![ContextPack workflow diagram](docs/hero.jpg)

---

## Features

- **SQLite + FTS5 (built-in `node:sqlite`):** Full-text search across title, summary, and Markdown bodies in a single local `.db` file — no native addons required.
- **Capture URLs or Paste Markdown:** Web articles, YouTube transcripts (English-first with timestamps & default-language fallback), or offline raw Markdown paste.
- **Duplicate detection + Re-capture:** Prevents duplicate URLs and updates existing entries in place.
- **Minimal 4-tool MCP server (`stdio` + Streamable HTTP):** Low Turn-0 token tax with `search_sources`, `get_source` (`max_tokens`, `skip_frontmatter`, `code_only`, `section`), `save_url`, and `list_folders`.
- **CLI included:** `capture`, `list`, `search`, `get`, and `mcp` (`stdio`).
- **Provider-agnostic Compile (optional):** Generate & save `SKILL.md`, Cursor `rules.mdc`, `CLAUDE.md`, `AGENTS.md`, or `.cursorrules` using **Ollama**, **LM Studio**, **OpenAI**, **OpenRouter**, **Groq**, **DeepSeek**, or **Anthropic**.
- **Save straight to disk:** Write Markdown or compiled skills directly into your project repo or Obsidian vault.
- **Monochrome dev workspace:** Radix UI + Tailwind v4 + `cmdk` (`⌘K`) + `sonner` + local Inter/JetBrains Mono fonts.

---

## Quickstart

Requires **Node.js `>=22.13`**.

```sh
git clone https://github.com/adafromscratch/contextpack.git
cd contextpack
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) — no sign-in required.

### Optional `.env.local`
```sh
cp .env.example .env.local
```

```env
# Ollama (100% offline, default example)
LLM_BASE_URL=http://localhost:11434/v1
LLM_API_KEY=
LLM_MODEL=llama3.1

# Or OpenAI / OpenRouter / LM Studio / Groq / DeepSeek:
# LLM_BASE_URL=https://api.openai.com/v1
# LLM_API_KEY=sk-...
# LLM_MODEL=gpt-4.1-mini

# Or native Anthropic:
# ANTHROPIC_API_KEY=sk-ant-...
```

---

## CLI

```sh
npm run cli -- capture https://example.org/docs --mode compact
npm run cli -- search "migrations"
npm run cli -- get <id> --section "Usage" --max-tokens 512
npm run cli -- mcp   # stdio MCP server
```

---

## MCP Setup (Cursor / Claude Code)

Recommended **`stdio`** (no open port, no API key):

```json
{
  "mcpServers": {
    "contextpack": {
      "command": "node",
      "args": ["--import", "tsx", "/path/to/contextpack/bin/cli.ts", "mcp"]
    }
  }
}
```

Or **Streamable HTTP** (`http://localhost:3000/api/mcp`) while `npm run dev` / `npm start` is running. Set `MCP_TOKEN` if you ever expose it beyond localhost.

---

## Verify

```sh
npm run typecheck
npm test
npm run build
```

## License

MIT · Built by [Ada from Scratch](https://www.youtube.com/@adafromscratch)
