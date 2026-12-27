import { lookup } from "node:dns/promises";
import http from "node:http";
import https from "node:https";
import ipaddr from "ipaddr.js";
import { Problem } from "./http";
import { webUrl } from "./schema";

export function isPublic(address: string) {
  const ip = ipaddr.process(address);
  return ip.range() === "unicast" && (ip.kind() === "ipv4" || /^[23]/.test(ip.toString()));
}

const limit = 2_000_000;
async function request(url: URL, signal: AbortSignal) {
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const addresses = await lookup(host, { all: true, order: "ipv4first" });
  if (!addresses.length || !addresses.every(a => isPublic(a.address)))
    throw new Problem(400, "Only public websites are supported.");
  const { address, family } = addresses[0];
  const client = url.protocol === "https:" ? https : http;
  return new Promise<http.IncomingMessage>((resolve, reject) => {
    // Pin the checked address for this connection while retaining TLS hostname verification.
    client.get(url, {
      signal, agent: false, family,
      lookup: (_name, _options, done) => done(null, address, family),
      headers: { Accept: "text/html,application/xhtml+xml", "User-Agent": "ContextPack/1.0" },
    }, resolve).on("error", reject);
  });
}

export async function fetchArticle(input: string) {
  const signal = AbortSignal.timeout(15_000);
  let url = new URL(input);
  try {
    for (let i = 0; i <= 4; i++) {
      webUrl.parse(url.href);
      const response = await request(url, signal);
      const status = response.statusCode ?? 0;
      const location = response.headers.location;
      if ([301, 302, 303, 307, 308].includes(status) && location) {
        response.destroy();
        url = new URL(location, url);
        continue;
      }
      if (status !== 200 || !/^(text\/html|application\/xhtml\+xml)(;|$)/i.test(response.headers["content-type"] ?? "")) {
        response.destroy();
        throw new Problem(422, "Expected a publicly readable HTML article.");
      }
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const chunk of response as AsyncIterable<Buffer>) {
        size += chunk.length;
        if (size > limit) {
          response.destroy();
          throw new Problem(413, "Page exceeds the 2 MB limit.");
        }
        chunks.push(chunk);
      }
      return { html: Buffer.concat(chunks).toString("utf8"), url: url.href };
    }
    throw new Problem(422, "Too many redirects.");
  } catch (error) {
    if (error instanceof Problem) throw error;
    throw new Problem(422, "Unable to fetch this page.");
  }
}
