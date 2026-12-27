"use client";

import { useEffect, useMemo, useState } from "react";
import Markdown from "react-markdown";
import remarkGfm from "remark-gfm";
import { toast } from "sonner";
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Folder as FolderIcon,
  FolderOutput,
  RefreshCw,
  Trash2,
} from "lucide-react";
import { budgets, format, type Budget, type CompiledSkill, type Entry, type Folder, type Format, type Source } from "@/lib/schema";
import { codePreview, tokenLabel, withoutFrontmatter } from "@/lib/preview";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";

const formatMeta: Record<Format, string> = {
  "SKILL.md": "Reusable agent skill file",
  "rules.mdc": "Cursor .cursor/rules/*.mdc",
  "CLAUDE.md": "Claude Code instructions",
  "AGENTS.md": "Cross-agent instructions",
  ".cursorrules": "Legacy Cursor rules",
};

export function TokenBadge({ entry, className }: { entry: Entry; className?: string }) {
  const saved = entry.raw_tokens !== null && entry.raw_tokens > entry.cleaned_tokens;
  return (
    <span
      className={cn(
        "inline-flex items-center font-mono text-[11px] tabular-nums",
        saved ? "text-emerald-400" : "text-neutral-500",
        className
      )}
      title={
        entry.raw_tokens === null
          ? "Estimated Markdown tokens."
          : "Original HTML/captions/raw → saved Markdown including frontmatter (o200k_base)"
      }
    >
      {tokenLabel(entry)}
    </span>
  );
}

export function CopyButton({
  value,
  label,
  title,
  variant = "secondary",
  size = "sm",
}: {
  value: string;
  label: string;
  title?: string;
  variant?: "default" | "secondary" | "outline" | "ghost";
  size?: "default" | "sm";
}) {
  const [copied, setCopied] = useState(false);
  return (
    <Button
      variant={variant}
      size={size}
      disabled={!value}
      title={copied ? "Copied" : title ?? label}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value);
          setCopied(true);
          toast.success(`${label} copied`);
          setTimeout(() => setCopied(false), 1600);
        } catch {
          toast.error("Clipboard unavailable. Select and copy manually.");
        }
      }}
    >
      {copied ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : label}
    </Button>
  );
}

export function Modal({
  title,
  description,
  children,
  close,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  close: () => void;
}) {
  return (
    <Dialog open onOpenChange={(open) => { if (!open) close(); }}>
      <DialogContent title={title} description={description}>
        {children}
      </DialogContent>
    </Dialog>
  );
}

export async function request(url: string, input?: unknown, method = "POST") {
  const response = await fetch(url, {
    method,
    headers: { "Content-Type": "application/json" },
    body: input === undefined ? undefined : JSON.stringify(input),
  });
  if (!response.ok) {
    const error = (await response.json().catch(() => null)) as { error?: string } | null;
    throw new Error(error?.error || "Could not complete the request.");
  }
  return response;
}

type Props = {
  source: Source;
  folders: Folder[];
  exportDir: string;
  refresh: () => Promise<void>;
  onUpdated: (source: Source) => void;
  back: () => void;
  notify: (message: string) => void;
  disabled: boolean;
  setBusy: (value: boolean) => void;
};

export default function Viewer({
  source,
  folders,
  exportDir,
  refresh,
  onUpdated,
  back,
  notify,
  disabled,
  setBusy,
}: Props) {
  const [view, setView] = useState<"preview" | "raw" | "agent">("preview");
  const [agent, setAgent] = useState<"MCP Token Budget" | "Code Only" | "Full">("MCP Token Budget");
  const [budget, setBudget] = useState<Budget>(128);
  const [previews, setPreviews] = useState<Record<Budget, string>>();
  const [previewError, setPreviewError] = useState("");
  const [compiling, setCompiling] = useState(false);
  const [savedSkills, setSavedSkills] = useState<CompiledSkill[]>([]);
  const [file, setFile] = useState<{ name: Format; text: string }>();
  const [diskDialog, setDiskDialog] = useState<{ kind: "markdown" | "skill"; format?: Format }>();
  const [targetDir, setTargetDir] = useState(exportDir);

  const path = "/api/sources/" + source.id;
  const markdown = source.markdown_content;
  const code = useMemo(() => codePreview(markdown), [markdown]);
  const budgetMode = view === "agent" && agent === "MCP Token Budget";
  const displayed =
    view === "raw" || agent === "Full"
      ? markdown
      : agent === "Code Only"
        ? code.preview
        : previews?.[budget];
  const isRemoteUrl = /^https?:\/\//i.test(source.url);

  useEffect(() => {
    setTargetDir(exportDir);
  }, [exportDir]);

  useEffect(() => {
    let ignore = false;
    void fetch(path + "/skills")
      .then((r) => (r.ok ? (r.json() as Promise<CompiledSkill[]>) : []))
      .then((rows) => {
        if (!ignore) setSavedSkills(rows);
      })
      .catch(() => {});
    return () => {
      ignore = true;
    };
  }, [path]);

  useEffect(() => {
    if (!budgetMode || previews) return;
    let ignore = false;
    setPreviewError("");
    void request(path, undefined, "GET")
      .then((response) => response.json() as Promise<Record<Budget, string>>)
      .then((data) => {
        if (!ignore) setPreviews(data);
      })
      .catch(() => {
        if (!ignore) setPreviewError("Preview unavailable. Reopen this mode to retry.");
      });
    return () => {
      ignore = true;
    };
  }, [budgetMode, path, previews]);

  async function compile(name: Format) {
    setBusy(true);
    setCompiling(true);
    try {
      const result = await request(path + "/compile", { format: name });
      const text = await result.text();
      setFile({ name, text });
      const rows = (await fetch(path + "/skills").then((r) => (r.ok ? r.json() : []))) as CompiledSkill[];
      setSavedSkills(rows);
      toast.success(`Compiled & saved ${name}`);
    } catch (error) {
      const message = (error as Error).message;
      notify(message);
      toast.error(message);
    } finally {
      setBusy(false);
      setCompiling(false);
    }
  }

  async function recapture() {
    if (!isRemoteUrl) return;
    setBusy(true);
    try {
      const res = await request("/api/capture", {
        url: source.url,
        mode: source.mode,
        folderId: source.folder_id,
        recapture: true,
      });
      const updated = (await res.json()) as Source;
      setPreviews(undefined);
      onUpdated(updated);
      toast.success("Source re-captured");
      await refresh();
    } catch (error) {
      const message = (error as Error).message;
      notify(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="flex min-h-0 min-w-0 flex-1 flex-col bg-[#0a0a0a]">
      {/* Primary toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800 bg-[#0d0d0d] px-3 py-2">
        <Tabs value={view} onValueChange={(v) => setView(v as "preview" | "raw" | "agent")}>
          <TabsList aria-label="Source view">
            <TabsTrigger value="preview">Preview</TabsTrigger>
            <TabsTrigger value="raw">Raw</TabsTrigger>
            <TabsTrigger value="agent">Agent Preview</TabsTrigger>
          </TabsList>
        </Tabs>

        <div className="flex items-center gap-1.5">
          <div className="relative hidden h-7 items-center rounded-md border border-neutral-800 bg-[#0a0a0a] sm:flex">
            <FolderIcon className="pointer-events-none ml-2 h-3 w-3 text-neutral-500" />
            <select
              aria-label="Move to folder"
              value={source.folder_id ?? ""}
              disabled={disabled}
              onChange={async (event) => {
                const nextFolder = event.target.value || null;
                setBusy(true);
                try {
                  await request(path, { folder_id: nextFolder }, "PATCH");
                  toast.success(nextFolder ? "Moved to folder" : "Removed from folder");
                  await refresh();
                } catch (error) {
                  const message = (error as Error).message;
                  notify(message);
                  toast.error(message);
                } finally {
                  setBusy(false);
                }
              }}
              className="h-full max-w-[130px] appearance-none bg-transparent pl-1.5 pr-6 text-[11.5px] text-neutral-300 focus:outline-none cursor-pointer"
            >
              <option value="" className="bg-neutral-900 text-neutral-100">Unfiled</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id} className="bg-neutral-900 text-neutral-100">
                  {f.name}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-1.5 h-3 w-3 text-neutral-500" />
          </div>

          {isRemoteUrl && (
            <Button
              variant="ghost"
              size="icon"
              title="Re-capture URL"
              aria-label="Re-capture URL"
              disabled={disabled}
              onClick={() => void recapture()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          )}

          <Button
            variant="ghost"
            size="icon"
            title="Save Markdown to disk"
            aria-label="Save Markdown to disk"
            disabled={disabled}
            onClick={() => setDiskDialog({ kind: "markdown" })}
          >
            <FolderOutput className="h-3.5 w-3.5" />
          </Button>

          <Button
            variant="destructive"
            size="icon"
            title="Delete source"
            aria-label="Delete source"
            disabled={disabled}
            onClick={async () => {
              if (!confirm("Delete this source permanently?")) return;
              setBusy(true);
              try {
                await request(path, undefined, "DELETE");
                toast.success("Source deleted");
                back();
                await refresh();
              } catch (error) {
                const message = (error as Error).message;
                notify(message);
                toast.error(message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>

          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="default" size="sm" disabled={disabled}>
                {compiling ? "Compiling…" : "Compile"}
                <ChevronDown className="h-3 w-3 opacity-70" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuLabel>Generate with local/BYOK LLM</DropdownMenuLabel>
              <DropdownMenuSeparator />
              {format.options.map((name) => {
                const existing = savedSkills.find((s) => s.format === name);
                return (
                  <DropdownMenuItem
                    key={name}
                    disabled={disabled}
                    onSelect={() => {
                      if (existing) setFile({ name, text: existing.content });
                      else void compile(name);
                    }}
                  >
                    <div className="flex w-full items-center justify-between gap-2">
                      <span className="font-mono text-xs font-medium text-neutral-100">{name}</span>
                      {existing && <span className="font-mono text-[10px] text-emerald-400">saved</span>}
                    </div>
                    <span className="text-[11px] text-neutral-500">{formatMeta[name]}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>

      {/* Slim context & copy bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 bg-[#0a0a0a] px-3 py-1.5">
        <TokenBadge entry={source} />
        <div className="flex items-center gap-1.5">
          <CopyButton
            value={markdown}
            label="Raw Markdown"
            title="Copy raw Markdown with frontmatter"
            variant="ghost"
          />
          <CopyButton
            value={code.blocks}
            label="Code Blocks"
            title={code.blocks ? "Copy fenced code blocks" : "No fenced code blocks"}
            variant="ghost"
          />
        </div>
      </div>

      {/* Agent Preview controls */}
      {view === "agent" && (
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-800/80 bg-[#0f0f0f] px-3 py-1.5">
          <Tabs value={agent} onValueChange={(v) => setAgent(v as typeof agent)}>
            <TabsList aria-label="Agent Preview mode">
              <TabsTrigger value="MCP Token Budget">MCP Token Budget</TabsTrigger>
              <TabsTrigger value="Code Only">Code Only</TabsTrigger>
              <TabsTrigger value="Full">Full</TabsTrigger>
            </TabsList>
          </Tabs>

          {budgetMode ? (
            <div className="flex items-center gap-2">
              <span className="font-mono text-[11px] text-neutral-500">max_tokens</span>
              <Tabs value={String(budget)} onValueChange={(v) => setBudget(Number(v) as Budget)}>
                <TabsList aria-label="Token budget">
                  {budgets.map((n) => (
                    <TabsTrigger key={n} value={String(n)}>
                      {n}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </Tabs>
            </div>
          ) : (
            <span className="font-mono text-[11px] text-neutral-500">
              {agent === "Code Only" ? "fenced blocks + headings" : "full saved file"}
            </span>
          )}
        </div>
      )}

      {/* Document body */}
      <div className="flex-1 overflow-auto px-5 py-6 md:px-8" key={view + agent + budget}>
        <div className="mx-auto max-w-[920px]">
          {view !== "preview" ? (
            displayed === undefined ? (
              <p role="status" className="font-mono text-xs text-neutral-500">
                {previewError || "Loading MCP preview…"}
              </p>
            ) : displayed === "" ? (
              <p className="text-xs text-neutral-500">No fenced code blocks in this capture.</p>
            ) : (
              <pre className="whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-[#0f0f0f] p-4 font-mono text-[12px] leading-relaxed text-neutral-200">
                {displayed}
              </pre>
            )
          ) : (
            <>
              {isRemoteUrl ? (
                <a
                  href={source.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11.5px] text-neutral-400 hover:text-neutral-200"
                >
                  {new URL(source.url).hostname.replace(/^www\./, "")}
                  <ExternalLink className="h-3 w-3" />
                </a>
              ) : (
                <span className="font-mono text-[11.5px] text-neutral-500">local markdown</span>
              )}

              <h1 className="mt-2 text-2xl font-semibold tracking-tight text-neutral-100 md:text-[26px]">
                {source.title}
              </h1>

              <div className="mt-2.5 flex flex-wrap items-center gap-2 border-b border-neutral-800 pb-4 font-mono text-[11px] text-neutral-500">
                <span className="rounded border border-neutral-800 bg-neutral-900/70 px-1.5 py-0.5 text-neutral-300">
                  {source.source_type}
                </span>
                <span className="rounded border border-neutral-800 bg-neutral-900/70 px-1.5 py-0.5 text-neutral-300">
                  {source.mode.replace("_", " ")}
                </span>
                <time>
                  {new Date(source.created_at).toLocaleDateString("en-US", {
                    month: "short",
                    day: "numeric",
                    year: "numeric",
                  })}
                </time>
              </div>

              <div className="cp-prose py-3 pb-16">
                <Markdown
                  skipHtml
                  remarkPlugins={[remarkGfm]}
                  components={{
                    img: () => null,
                    a: ({ href, children }) =>
                      /^https?:\/\//i.test(href ?? "") ? (
                        <a href={href} target="_blank" rel="noopener noreferrer">
                          {children}
                        </a>
                      ) : (
                        <>{children}</>
                      ),
                  }}
                >
                  {withoutFrontmatter(markdown)}
                </Markdown>
              </div>
            </>
          )}
        </div>
      </div>

      {file && (
        <Modal
          title={file.name}
          description="Saved in local SQLite. Review before adding to your project."
          close={() => setFile(undefined)}
        >
          <pre className="max-h-[46dvh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-[#0a0a0a] p-3 font-mono text-[11.5px] leading-relaxed text-neutral-200">
            {file.text}
          </pre>
          <div className="mt-4 flex flex-wrap justify-end gap-2">
            <Button variant="outline" size="sm" disabled={disabled} onClick={() => void compile(file.name)}>
              <RefreshCw className="h-3 w-3" />
              Regenerate
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setDiskDialog({ kind: "skill", format: file.name })}
            >
              <FolderOutput className="h-3.5 w-3.5" />
              Save to disk
            </Button>
            <CopyButton value={file.text} label="Copy" variant="secondary" />
            <Button variant="default" size="sm" asChild>
              <a
                download={file.name}
                href={"data:text/plain;charset=utf-8," + encodeURIComponent(file.text)}
              >
                <Download className="h-3.5 w-3.5" />
                Download
              </a>
            </Button>
          </div>
        </Modal>
      )}

      {diskDialog && (
        <Modal
          title="Save to disk"
          description="Target project directory or Obsidian vault path on this machine."
          close={() => setDiskDialog(undefined)}
        >
          <form
            onSubmit={async (event) => {
              event.preventDefault();
              setBusy(true);
              try {
                const res = await request(path + "/export-disk", {
                  baseDir: targetDir,
                  kind: diskDialog.kind,
                  format: diskDialog.format,
                });
                const saved = (await res.json()) as { path: string };
                toast.success(`Saved to ${saved.path}`);
                setDiskDialog(undefined);
              } catch (error) {
                toast.error((error as Error).message);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="flex h-9 items-center gap-2 rounded-md border border-neutral-800 bg-[#0a0a0a] px-3 focus-within:border-neutral-600">
              <input
                value={targetDir}
                onChange={(e) => setTargetDir(e.target.value)}
                placeholder="/path/to/repo-or-vault"
                required
                className="min-w-0 flex-1 bg-transparent font-mono text-xs text-neutral-100 focus:outline-none"
              />
            </label>
            <div className="mt-4 flex justify-end">
              <Button type="submit" variant="default" disabled={disabled}>
                Write file
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </section>
  );
}
