import type { Metadata } from "next";
import { Toaster } from "sonner";
import "@fontsource-variable/inter";
import "@fontsource-variable/jetbrains-mono";
import "./globals.css";

export const metadata: Metadata = {
  title: "ContextPack (Local)",
  description: "Local-first Markdown context packer & MCP server for Cursor and Claude Code.",
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className="dark">
      <body className="antialiased">
        {children}
        <Toaster
          theme="dark"
          position="bottom-right"
          toastOptions={{
            className: "!bg-neutral-950 !border-neutral-800 !text-neutral-100 !text-xs !shadow-xl",
          }}
        />
      </body>
    </html>
  );
}
