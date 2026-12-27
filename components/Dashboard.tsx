"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import {
  ArrowLeft,
  ChevronDown,
  Command as CommandIcon,
  Download,
  FilePlus2,
  FileText,
  Folder as FolderIcon,
  FolderPlus,
  Layers3,
  Link2,
  Menu,
  PanelLeft,
  Pencil,
  Play,
  Plus,
  Search,
  Terminal,
  Trash2,
  X,
} from "lucide-react";
import { mode, source, type Entry, type Folder, type Mode, type Source } from "@/lib/schema";
import { Brand } from "./Brand";
import Viewer, { CopyButton, Modal, request, TokenBadge } from "./Viewer";
import { Button } from "@/components/ui/button";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { cn } from "@/lib/utils";

type DialogKind = "settings" | "folder" | "renameFolder" | "paste";
type Meta = {
  dbPath: string;
  exportDir: string;
  projectDir: string;
  llm: { kind: string; model: string } | null;
  mcpFootprint: { toolCount: number; instructionsTokens: number; schemaTokens: number; totalTokens: number };
};
const labels: Record<Mode, string> = { full: "Full", compact: "Compact", code_only: "Code Only" };
const formatNum = new Intl.NumberFormat("en-US");

export default function Dashboard({
  initialFolders = [],
  initialEntries = [],
  initialDocument,
}: {
  initialFolders?: Folder[];
  initialEntries?: Entry[];
  initialDocument?: Source;
}) {
  const [folders, setFolders] = useState<Folder[]>(initialFolders);
  const [entries, setEntries] = useState<Entry[]>(initialEntries);
  const [loaded, setLoaded] = useState(true);
  const [meta, setMeta] = useState<Meta>();
  const [folder, setFolder] = useState<string>();
  const [selected, setSelected] = useState<string | undefined>(initialDocument?.id);
  const [document, setDocument] = useState<Source | undefined>(initialDocument);
  const [query, setQuery] = useState("");
  const [url, setUrl] = useState("");
  const [captureMode, setMode] = useState<Mode>("full");
  const [busy, setBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [drawer, setDrawer] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [reading, setReading] = useState(false);
  const [dialog, setDialog] = useState<DialogKind>();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mcpTab, setMcpTab] = useState<"stdio" | "http">("stdio");
  const [error, notify] = useState("");
  const [modalError, setModalError] = useState("");
  const [ftsIds, setFtsIds] = useState<Set<string> | null>(null);
  const searchRef = useRef<HTMLInputElement>(null);

  const refresh = useCallback(async () => {
    try {
      const [groups, list, info] = await Promise.all([
        fetch("/api/folders").then(r => r.json() as Promise<Folder[]>),
        fetch("/api/sources").then(r => r.json() as Promise<Entry[]>),
        fetch("/api/meta").then(r => r.json() as Promise<Meta>),
      ]);
      setFolders(groups);
      setEntries(list);
      setMeta(info);
      setLoaded(true);
    } catch {
      notify("Could not load local SQLite library.");
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setPaletteOpen(open => !open);
        return;
      }
      if (event.key === "/" && !event.metaKey && !event.ctrlKey && !event.altKey) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
        event.preventDefault();
        searchRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const title = folders.find(item => item.id === folder)?.name ?? "All Sources";
  const scoped = useMemo(
    () => entries.filter(entry => !folder || folder === entry.folder_id),
    [entries, folder]
  );
  const trimmedQuery = query.trim();
  const visible = scoped.filter(entry => {
    if (!trimmedQuery) return true;
    const localMatch = [entry.title, entry.url, entry.summary]
      .join(" ")
      .toLowerCase()
      .includes(trimmedQuery.toLowerCase());
    return localMatch || (ftsIds ? ftsIds.has(entry.id) : false);
  });
  const active = visible.find(item => item.id === selected) ?? visible[0];

  useEffect(() => {
    if (!trimmedQuery || trimmedQuery.length < 2) {
      setFtsIds(null);
      return;
    }
    const timer = setTimeout(() => {
      const params = new URLSearchParams({ q: trimmedQuery });
      if (folder) params.set("folder", folder);
      void fetch(`/api/sources/search?${params.toString()}`)
        .then(res => (res.ok ? (res.json() as Promise<Entry[]>) : null))
        .then(rows => {
          if (rows) setFtsIds(new Set(rows.map(r => r.id)));
        })
        .catch(() => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [trimmedQuery, folder]);

  const stats = useMemo(() => {
    let raw = 0;
    let clean = 0;
    for (const entry of scoped) {
      if (entry.raw_tokens !== null && entry.raw_tokens > 0) {
        raw += entry.raw_tokens;
        clean += entry.cleaned_tokens;
      }
    }
    const saved = raw - clean;
    const pct = raw > 0 ? Math.round((saved / raw) * 100) : 0;
    return { saved, pct };
  }, [scoped]);

  useEffect(() => {
    if (!active || active.id === document?.id) return;
    let ignore = false;
    void fetch(`/api/sources/${active.id}?full=1`)
      .then(r => (r.ok ? (r.json() as Promise<Source>) : Promise.reject()))
      .then(data => {
        if (!ignore) setDocument(data);
      })
      .catch(() => {
        if (!ignore) notify("Could not open this source.");
      });
    return () => {
      ignore = true;
    };
  }, [active?.id, document?.id]);

  function chooseFolder(id?: string) {
    setFolder(id);
    setDrawer(false);
    setReading(false);
    setQuery("");
    setSelected(undefined);
  }
  async function runModal(task: () => Promise<void>) {
    setBusy(true);
    setModalError("");
    try {
      await task();
    } catch (e) {
      setModalError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function open(name: DialogKind) {
    setDrawer(false);
    setDialog(name);
    setModalError("");
  }
  function close() {
    setDialog(undefined);
    setModalError("");
  }

  const stdioConfig = JSON.stringify(
    {
      mcpServers: {
        contextpack: {
          command: "node",
          args: ["--import", "tsx", `${meta?.projectDir ?? "/path/to/contextpack-local"}/bin/cli.ts`, "mcp"],
        },
      },
    },
    null,
    2
  );

  const origin = typeof window !== "undefined" ? location.origin : "http://localhost:3000";
  const httpConfig = JSON.stringify(
    {
      mcpServers: {
        contextpack: {
          url: `${origin}/api/mcp`,
        },
      },
    },
    null,
    2
  );

  return (
    <main
      className={cn(
        "grid h-dvh grid-cols-1 bg-[#0a0a0a] text-neutral-100",
        sidebarOpen ? "lg:grid-cols-[192px_minmax(0,1fr)]" : "lg:grid-cols-[minmax(0,1fr)]"
      )}
    >
      {drawer && (
        <button
          aria-label="Close sidebar"
          className="fixed inset-0 z-30 bg-black/70 lg:hidden"
          onClick={() => setDrawer(false)}
        />
      )}

      {/* Sidebar */}
      <aside
        className={cn(
          "flex min-h-0 flex-col border-r border-neutral-800 bg-[#0d0d0d] px-2",
          drawer ? "fixed inset-y-0 left-0 z-40 w-[220px]" : sidebarOpen ? "hidden lg:flex" : "hidden"
        )}
      >
        <div className="flex h-12 items-center px-2">
          <Brand />
        </div>

        <nav className="mt-1 flex-1 space-y-0.5 overflow-auto">
          <button
            disabled={busy}
            aria-pressed={!folder}
            onClick={() => chooseFolder()}
            className={cn(
              "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] font-medium transition-colors cursor-pointer",
              !folder ? "bg-neutral-900 text-neutral-100" : "text-neutral-400 hover:bg-neutral-900/60 hover:text-neutral-200"
            )}
          >
            <Layers3 className="h-3.5 w-3.5 shrink-0" />
            <span>All Sources</span>
            <span className="ml-auto font-mono text-[11px] text-neutral-500">{entries.length}</span>
          </button>

          <div className="mt-5 flex items-center justify-between px-2 pb-1">
            <span className="text-[10.5px] font-medium uppercase tracking-wider text-neutral-500">Folders</span>
            <button
              title="New folder"
              aria-label="New folder"
              disabled={busy}
              onClick={() => open("folder")}
              className="inline-flex h-5 w-5 items-center justify-center rounded text-neutral-500 hover:bg-neutral-900 hover:text-neutral-200 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
            </button>
          </div>

          {folders.map(item => {
            const count = entries.filter(e => e.folder_id === item.id).length;
            const activeFolder = folder === item.id;
            return (
              <button
                key={item.id}
                disabled={busy}
                aria-pressed={activeFolder}
                onClick={() => chooseFolder(item.id)}
                className={cn(
                  "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] transition-colors cursor-pointer",
                  activeFolder
                    ? "bg-neutral-900 font-medium text-neutral-100"
                    : "text-neutral-400 hover:bg-neutral-900/60 hover:text-neutral-200"
                )}
              >
                <FolderIcon className="h-3.5 w-3.5 shrink-0 text-neutral-500" />
                <span className="truncate">{item.name}</span>
                <span className="ml-auto font-mono text-[11px] text-neutral-500">{count}</span>
              </button>
            );
          })}

          {!folders.length && (
            <button
              disabled={busy}
              onClick={() => open("folder")}
              className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12px] text-neutral-500 hover:bg-neutral-900/60 hover:text-neutral-300 cursor-pointer"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>New folder</span>
            </button>
          )}
        </nav>

        <div className="mt-2 border-t border-neutral-800 py-2 space-y-1">
          <button
            disabled={busy}
            onClick={() => open("settings")}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[12.5px] text-neutral-400 hover:bg-neutral-900/60 hover:text-neutral-100 cursor-pointer"
          >
            <Terminal className="h-3.5 w-3.5" />
            <span>MCP &amp; Local Info</span>
          </button>
          <div className="px-2 py-1 font-mono text-[10px] text-neutral-600 truncate" title={meta?.dbPath}>
            sqlite · local-first
          </div>
        </div>
      </aside>

      {/* Main area */}
      <div className="flex min-h-0 min-w-0 flex-col">
        <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-neutral-800 bg-[#0d0d0d] px-3">
          <div className="flex min-w-0 items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="lg:hidden"
              title="Menu"
              aria-label="Menu"
              onClick={() => setDrawer(true)}
            >
              <Menu className="h-4 w-4" />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="hidden lg:inline-flex"
              title={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              aria-label={sidebarOpen ? "Collapse sidebar" : "Expand sidebar"}
              onClick={() => setSidebarOpen(open => !open)}
            >
              <PanelLeft className="h-3.5 w-3.5" />
            </Button>
            <h1 className="truncate text-[13.5px] font-semibold tracking-tight text-neutral-100">{title}</h1>
            {stats.saved > 0 && (
              <span
                className="hidden font-mono text-[11px] tabular-nums text-emerald-400 sm:inline"
                title="Tokens saved across measured sources in this view"
              >
                -{formatNum.format(stats.saved)} tok ({stats.pct}%)
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5">
            <Button
              variant="outline"
              size="sm"
              className="hidden sm:inline-flex text-neutral-400"
              onClick={() => setPaletteOpen(true)}
            >
              <CommandIcon className="h-3 w-3" />
              <span>Search</span>
              <kbd className="ml-1 rounded border border-neutral-800 bg-neutral-900 px-1 py-0.5 text-[10px] leading-none text-neutral-500">
                ⌘K
              </kbd>
            </Button>
            <Button variant="outline" size="sm" disabled={busy} onClick={() => open("paste")}>
              <FilePlus2 className="h-3 w-3" />
              <span className="hidden sm:inline">Paste MD</span>
            </Button>
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => open("settings")}>
              <Terminal className="h-3 w-3" />
              <span className="hidden sm:inline">MCP</span>
            </Button>
          </div>
        </header>

        {/* Capture bar */}
        <form
          className={cn(
            "flex shrink-0 flex-wrap items-center gap-2 border-b border-neutral-800 bg-[#0a0a0a] px-3 py-2",
            reading && "hidden md:flex"
          )}
          onSubmit={async event => {
            event.preventDefault();
            if (busy) return;
            setSaving(true);
            setBusy(true);
            notify("");
            try {
              const response = await request("/api/capture", { url, mode: captureMode, folderId: folder });
              const saved = source.parse(await response.json());
              setDocument(saved);
              setSelected(saved.id);
              setQuery("");
              setUrl("");
              setFolder(saved.folder_id ?? undefined);
              toast.success("Source captured");
              await refresh();
              setReading(true);
            } catch (e) {
              const message = (e as Error).message;
              notify(message);
              toast.error(message);
            } finally {
              setSaving(false);
              setBusy(false);
            }
          }}
        >
          <label className="flex h-8 min-w-[200px] flex-1 items-center gap-2 rounded-md border border-neutral-800 bg-[#0f0f0f] px-2.5 text-neutral-500 focus-within:border-neutral-600">
            <Link2 className="h-3.5 w-3.5 shrink-0" />
            <input
              type="url"
              aria-label="Source URL"
              value={url}
              placeholder="Paste an article or YouTube URL…"
              required
              disabled={saving}
              onChange={event => setUrl(event.target.value)}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-neutral-100 focus:outline-none"
            />
          </label>

          <div className="relative flex h-8 items-center rounded-md border border-neutral-800 bg-[#0f0f0f]">
            <select
              aria-label="Capture mode"
              value={captureMode}
              disabled={saving}
              onChange={event => setMode(mode.parse(event.target.value))}
              className="h-full appearance-none bg-transparent pl-2.5 pr-7 text-[12px] text-neutral-200 focus:outline-none cursor-pointer"
            >
              {mode.options.map(value => (
                <option key={value} value={value} className="bg-neutral-900 text-neutral-100">
                  {labels[value]}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-2 h-3 w-3 text-neutral-500" />
          </div>

          <Button type="submit" variant="default" disabled={busy}>
            <Plus className="h-3.5 w-3.5" />
            {saving ? "Capturing…" : "Capture"}
          </Button>
        </form>

        {error && (
          <div
            role="alert"
            className="flex items-center justify-between gap-2 border-b border-red-900/60 bg-red-950/30 px-3 py-1.5 text-xs text-red-300"
          >
            <span>{error}</span>
            <button
              title="Dismiss"
              aria-label="Dismiss"
              onClick={() => notify("")}
              className="inline-flex h-5 w-5 items-center justify-center rounded hover:bg-red-900/40 cursor-pointer"
            >
              <X className="h-3 w-3" />
            </button>
          </div>
        )}

        {/* Split pane: list + viewer */}
        <div className="grid min-h-0 flex-1 grid-cols-1 md:grid-cols-[clamp(220px,20vw,272px)_minmax(0,1fr)]">
          <section
            className={cn(
              "flex min-h-0 min-w-0 flex-col border-r border-neutral-800 bg-[#0d0d0d]",
              reading && "hidden md:flex"
            )}
          >
            <div className="space-y-2 border-b border-neutral-800 p-2">
              <label className="flex h-8 items-center gap-2 rounded-md border border-neutral-800 bg-[#0a0a0a] px-2.5 text-neutral-500 focus-within:border-neutral-600">
                <Search className="h-3.5 w-3.5 shrink-0" />
                <input
                  ref={searchRef}
                  type="search"
                  disabled={busy}
                  aria-label="Search sources"
                  placeholder="Filter sources"
                  value={query}
                  onChange={event => setQuery(event.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-[12px] text-neutral-100 focus:outline-none"
                />
                <kbd className="rounded border border-neutral-800 bg-neutral-900 px-1 py-0.5 text-[10px] leading-none text-neutral-500">
                  /
                </kbd>
              </label>

              {folder && (
                <div className="space-y-1">
                  <div className="flex items-center gap-1">
                    <Button variant="outline" size="sm" className="flex-1 justify-start" asChild>
                      <a href={`/api/folders/${folder}/export`} download>
                        <Download className="h-3 w-3" />
                        Export .zip
                      </a>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title="Rename folder"
                      aria-label="Rename folder"
                      disabled={busy}
                      onClick={() => open("renameFolder")}
                    >
                      <Pencil className="h-3 w-3" />
                    </Button>
                    <Button
                      variant="destructive"
                      size="icon"
                      title="Delete folder"
                      aria-label="Delete folder"
                      disabled={busy}
                      onClick={async () => {
                        if (!confirm(`Delete folder "${title}"? Sources will remain unfiled.`)) return;
                        setBusy(true);
                        try {
                          await request(`/api/folders/${folder}`, undefined, "DELETE");
                          toast.success("Folder deleted");
                          chooseFolder();
                          await refresh();
                        } catch (e) {
                          const message = (e as Error).message;
                          notify(message);
                          toast.error(message);
                        } finally {
                          setBusy(false);
                        }
                      }}
                    >
                      <Trash2 className="h-3 w-3" />
                    </Button>
                  </div>
                  <div className="grid grid-cols-2 gap-1">
                    <Button variant="ghost" size="sm" className="h-6 justify-center font-mono text-[10.5px]" asChild>
                      <a href={`/api/llms?folder=${folder}`} download>llms.txt</a>
                    </Button>
                    <Button variant="ghost" size="sm" className="h-6 justify-center font-mono text-[10.5px]" asChild>
                      <a href={`/api/llms?folder=${folder}&full=1`} download>llms-full.txt</a>
                    </Button>
                  </div>
                </div>
              )}
            </div>

            <div className="flex-1 overflow-auto p-1.5">
              {visible.map(entry => {
                const isActive = active?.id === entry.id;
                return (
                  <button
                    key={entry.id}
                    aria-pressed={isActive}
                    disabled={busy}
                    onClick={() => {
                      setSelected(entry.id);
                      setReading(true);
                    }}
                    className={cn(
                      "flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors cursor-pointer mb-0.5",
                      isActive ? "bg-neutral-900" : "hover:bg-neutral-900/50"
                    )}
                  >
                    <span className="mt-0.5 shrink-0 text-neutral-500">
                      {entry.source_type === "youtube" ? (
                        <Play className="h-3.5 w-3.5 text-rose-400/80" />
                      ) : (
                        <FileText className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span
                        className={cn(
                          "line-clamp-2 text-[12.5px] leading-snug break-words",
                          isActive ? "font-medium text-neutral-100" : "text-neutral-300"
                        )}
                      >
                        {entry.title}
                      </span>
                      <span className="mt-1 flex items-center gap-1.5 text-[11px] text-neutral-500">
                        <span className="truncate">
                          {entry.url.startsWith("http")
                            ? new URL(entry.url).hostname.replace(/^www\./, "")
                            : "local"}
                        </span>
                        <span>·</span>
                        <time className="whitespace-nowrap">
                          {new Date(entry.created_at).toLocaleDateString("en-US", {
                            month: "short",
                            day: "numeric",
                          })}
                        </time>
                      </span>
                      <span className="mt-1 flex flex-wrap items-center gap-1.5">
                        <TokenBadge entry={entry} className="text-[10.5px]" />
                        {entry.mode !== "full" && (
                          <span className="font-mono text-[10px] uppercase text-neutral-500">
                            {labels[entry.mode]}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                );
              })}

              {!active && (
                <p className="py-8 text-center text-xs text-neutral-500">
                  {!loaded ? "Loading…" : query ? "No matching sources" : "No sources yet"}
                </p>
              )}
            </div>
          </section>

          <div className={cn("flex min-h-0 min-w-0 flex-col bg-[#0a0a0a]", !reading && "hidden md:flex")}>
            {active && (
              <button
                className="flex items-center gap-1.5 border-b border-neutral-800 px-3 py-2 text-xs text-neutral-400 md:hidden cursor-pointer"
                onClick={() => setReading(false)}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back to sources
              </button>
            )}

            {active && document?.id === active.id ? (
              <Viewer
                key={document.id}
                source={document}
                folders={folders}
                exportDir={meta?.exportDir ?? ""}
                refresh={refresh}
                onUpdated={updated => setDocument(updated)}
                back={() => setReading(false)}
                disabled={busy}
                setBusy={setBusy}
                notify={notify}
              />
            ) : (
              <section className="flex flex-1 flex-col items-center justify-center px-6 text-center">
                {active || !loaded ? (
                  <p className="font-mono text-xs text-neutral-500">Loading…</p>
                ) : query ? (
                  <p className="text-xs text-neutral-500">No matching sources</p>
                ) : (
                  <div className="max-w-sm space-y-2">
                    <h2 className="text-sm font-medium text-neutral-200">Local library is empty</h2>
                    <p className="text-xs leading-relaxed text-neutral-500">
                      Paste a URL above, or click <span className="text-neutral-300">Paste MD</span> to import
                      raw Markdown. Everything stays in your local SQLite file with FTS5 search.
                    </p>
                    <p className="pt-1 font-mono text-[11px] text-neutral-600">
                      zero login · zero credits · stdio MCP
                    </p>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </div>

      {/* Command Palette */}
      <CommandDialog open={paletteOpen} onOpenChange={setPaletteOpen}>
        <CommandInput placeholder="Jump to a source, folder, or action…" />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <CommandGroup heading="Actions">
            <CommandItem onSelect={() => { setPaletteOpen(false); open("paste"); }}>
              <FilePlus2 />
              <span>Paste raw Markdown</span>
            </CommandItem>
            <CommandItem onSelect={() => { setPaletteOpen(false); open("settings"); }}>
              <Terminal />
              <span>Open MCP Config</span>
            </CommandItem>
            <CommandItem onSelect={() => { setPaletteOpen(false); open("folder"); }}>
              <FolderPlus />
              <span>New folder</span>
            </CommandItem>
            <CommandItem onSelect={() => {
              setPaletteOpen(false);
              window.location.href = folder ? `/api/llms?folder=${folder}` : "/api/llms";
            }}>
              <Download />
              <span>Download llms.txt</span>
            </CommandItem>
            <CommandItem onSelect={() => {
              setPaletteOpen(false);
              window.location.href = folder ? `/api/llms?folder=${folder}&full=1` : "/api/llms?full=1";
            }}>
              <Download />
              <span>Download llms-full.txt</span>
            </CommandItem>
          </CommandGroup>
          {folders.length > 0 && (
            <CommandGroup heading="Folders">
              <CommandItem onSelect={() => { chooseFolder(); setPaletteOpen(false); }}>
                <Layers3 />
                <span>All Sources</span>
              </CommandItem>
              {folders.map(item => (
                <CommandItem key={item.id} onSelect={() => { chooseFolder(item.id); setPaletteOpen(false); }}>
                  <FolderIcon />
                  <span>{item.name}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
          {entries.length > 0 && (
            <CommandGroup heading="Sources">
              {entries.slice(0, 40).map(entry => (
                <CommandItem
                  key={entry.id}
                  value={`${entry.title} ${entry.url}`}
                  onSelect={() => {
                    setFolder(entry.folder_id ?? undefined);
                    setSelected(entry.id);
                    setReading(true);
                    setPaletteOpen(false);
                  }}
                >
                  {entry.source_type === "youtube" ? <Play /> : <FileText />}
                  <span className="truncate">{entry.title}</span>
                </CommandItem>
              ))}
            </CommandGroup>
          )}
        </CommandList>
      </CommandDialog>

      {/* Modals */}
      {dialog && (
        <Modal
          title={{
            folder: "New folder",
            renameFolder: "Rename folder",
            paste: "Paste Markdown",
            settings: "MCP & Local Info",
          }[dialog]}
          close={close}
        >
          {dialog === "folder" && (
            <form
              onSubmit={event => {
                event.preventDefault();
                const name = new FormData(event.currentTarget).get("name");
                void runModal(async () => {
                  const result = await request("/api/folders", { name });
                  const created = (await result.json()) as Folder;
                  await refresh();
                  chooseFolder(created.id);
                  toast.success("Folder created");
                  close();
                });
              }}
            >
              <label className="flex h-9 items-center gap-2 rounded-md border border-neutral-800 bg-[#0a0a0a] px-3 text-neutral-500 focus-within:border-neutral-600">
                <FolderIcon className="h-3.5 w-3.5 shrink-0" />
                <input
                  name="name"
                  autoFocus
                  maxLength={80}
                  required
                  placeholder="Folder name"
                  aria-label="Folder name"
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-neutral-100 focus:outline-none"
                />
              </label>
              <div className="mt-4 flex justify-end">
                <Button type="submit" variant="default" disabled={busy}>Create folder</Button>
              </div>
            </form>
          )}

          {dialog === "renameFolder" && folder && (
            <form
              onSubmit={event => {
                event.preventDefault();
                const name = new FormData(event.currentTarget).get("name");
                void runModal(async () => {
                  await request(`/api/folders/${folder}`, { name }, "PATCH");
                  await refresh();
                  toast.success("Folder renamed");
                  close();
                });
              }}
            >
              <label className="flex h-9 items-center gap-2 rounded-md border border-neutral-800 bg-[#0a0a0a] px-3 text-neutral-500 focus-within:border-neutral-600">
                <FolderIcon className="h-3.5 w-3.5 shrink-0" />
                <input
                  name="name"
                  autoFocus
                  defaultValue={title}
                  maxLength={80}
                  required
                  placeholder="Folder name"
                  aria-label="Folder name"
                  className="min-w-0 flex-1 bg-transparent text-[13px] text-neutral-100 focus:outline-none"
                />
              </label>
              <div className="mt-4 flex justify-end">
                <Button type="submit" variant="default" disabled={busy}>Save name</Button>
              </div>
            </form>
          )}

          {dialog === "paste" && (
            <form
              className="space-y-2.5"
              onSubmit={event => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void runModal(async () => {
                  const res = await request("/api/capture", {
                    title: String(data.get("title") ?? ""),
                    raw: String(data.get("raw") ?? ""),
                    folderId: folder,
                    mode: captureMode,
                  });
                  const saved = source.parse(await res.json());
                  setDocument(saved);
                  setSelected(saved.id);
                  await refresh();
                  setReading(true);
                  toast.success("Markdown imported");
                  close();
                });
              }}
            >
              <input
                name="title"
                required
                autoFocus
                maxLength={300}
                placeholder="Title"
                className="h-9 w-full rounded-md border border-neutral-800 bg-[#0a0a0a] px-3 text-[13px] text-neutral-100 focus:border-neutral-600 focus:outline-none"
              />
              <textarea
                name="raw"
                required
                rows={10}
                placeholder="Paste raw Markdown or notes here…"
                className="w-full rounded-md border border-neutral-800 bg-[#0a0a0a] p-3 font-mono text-xs text-neutral-100 focus:border-neutral-600 focus:outline-none"
              />
              <div className="flex justify-end">
                <Button type="submit" variant="default" disabled={busy}>Import</Button>
              </div>
            </form>
          )}

          {dialog === "settings" && (
            <div className="space-y-3">
              <Tabs value={mcpTab} onValueChange={v => setMcpTab(v as "stdio" | "http")}>
                <TabsList className="w-full">
                  <TabsTrigger value="stdio" className="flex-1">stdio (Cursor / Claude Code)</TabsTrigger>
                  <TabsTrigger value="http" className="flex-1">Streamable HTTP</TabsTrigger>
                </TabsList>
              </Tabs>
              <pre className="max-h-[34dvh] overflow-auto whitespace-pre-wrap break-words rounded-md border border-neutral-800 bg-[#0a0a0a] p-3 font-mono text-[11.5px] leading-relaxed text-neutral-200">
                {mcpTab === "stdio" ? stdioConfig : httpConfig}
              </pre>
              {meta && (
                <div className="space-y-1 rounded-md border border-neutral-800/80 bg-[#0f0f0f] px-3 py-2 font-mono text-[10.5px] text-neutral-400">
                  <div className="truncate">DB: {meta.dbPath}</div>
                  <div>
                    Turn-0 MCP tax: {meta.mcpFootprint.toolCount} tools · {meta.mcpFootprint.totalTokens} tokens
                  </div>
                  <div>
                    LLM: {meta.llm ? `${meta.llm.kind} (${meta.llm.model})` : "not configured (optional)"}
                  </div>
                </div>
              )}
              <div className="flex justify-end">
                <CopyButton
                  label="Copy JSON"
                  value={mcpTab === "stdio" ? stdioConfig : httpConfig}
                  variant="default"
                />
              </div>
            </div>
          )}

          {modalError && (
            <p role="alert" className="mt-3 rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-xs text-red-300">
              {modalError}
            </p>
          )}
        </Modal>
      )}
    </main>
  );
}
