import { z } from "zod";

export class Problem extends Error {
  constructor(public status: number, message: string) { super(message); }
}

export function env(name: string) {
  const value = process.env[name];
  if (!value) throw new Problem(503, "This service is not configured.");
  return value;
}

export function checkOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(env("NEXT_PUBLIC_APP_URL")).origin)
    throw new Problem(403, "Invalid origin.");
}

export function checkLocalOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin) return;
  const host = request.headers.get("host");
  try {
    const parsed = new URL(origin);
    if (host && parsed.host === host) return;
    if (["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname)) return;
  } catch {}
  throw new Problem(403, "Invalid origin.");
}

export async function body<T>(req: Request, schema: z.ZodType<T>, maxBytes = 8192) {
  if (req.headers.get("content-type")?.split(";")[0] !== "application/json")
    throw new Problem(415, "Expected JSON.");
  const text = await req.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) throw new Problem(413, "Request too large.");
  try { return schema.parse(JSON.parse(text)); }
  catch { throw new Problem(400, "Check the request fields and try again."); }
}

export function failure(error: unknown) {
  if (error instanceof Problem) return error;
  if (error instanceof z.ZodError) return new Problem(400, "Invalid input.");
  // Log frame locations only. URLs, credentials and source text may occur in error messages.
  const frames = error instanceof Error ? error.stack?.split("\n")
    .filter(line => /^\s+at /.test(line))
    .map(line => line.match(/[\w.-]+\.[cm]?[jt]sx?:\d+:\d+/)?.[0])
    .filter(Boolean).slice(0, 6) : [];
  console.error("ContextPack operation failed", error instanceof Error ? error.name : "Unknown", frames?.join(" > "));
  return new Problem(500, "Could not complete the request.");
}

function checkHost(request: Request) {
  const rawHost = request.headers.get("host");
  if (!rawHost) return;
  const hostname = rawHost.replace(/:\d+$/, "").toLowerCase();
  const configured = process.env.NEXT_PUBLIC_APP_URL;
  if (["localhost", "127.0.0.1", "[::1]"].includes(hostname)) return;
  if (configured && URL.canParse(configured) && new URL(configured).hostname.toLowerCase() === hostname) return;
  throw new Problem(403, "Invalid host.");
}

export async function endpoint(run: (req?: Request) => Promise<Response>) {
  try {
    const response = await run();
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  } catch (error) {
    const { message, status } = failure(error);
    return Response.json({ error: message }, { status, headers: {
      "Cache-Control": "no-store", ...(status === 401 ? { "WWW-Authenticate": "Bearer" } : {}),
    } });
  }
}

export { checkHost };
