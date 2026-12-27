import { timingSafeEqual } from "node:crypto";
import { endpoint, Problem } from "@/lib/http";
import { serveHttp } from "@/lib/mcp";

export const maxDuration = 60;

function checkOptionalToken(req: Request) {
  const expected = process.env.MCP_TOKEN;
  if (!expected) return;
  const auth = req.headers.get("authorization") ?? "";
  const token = auth.startsWith("Bearer ") ? auth.slice(7) : "";
  const a = Buffer.from(token);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) {
    throw new Problem(401, "Invalid MCP token.");
  }
}

export function POST(req: Request) {
  return endpoint(async () => {
    checkOptionalToken(req);
    return serveHttp(req);
  });
}

export function GET(req: Request) {
  return endpoint(async () => {
    checkOptionalToken(req);
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  });
}
export const DELETE = GET;
