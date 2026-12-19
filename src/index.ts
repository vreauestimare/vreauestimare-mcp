/**
 * The Worker: `/mcp` (MCP over Streamable HTTP, both protocol eras, stateless), `/` (a short page), `/robots.txt`.
 * No authentication, no cookies, no storage, no logging of request content.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";
import { originRefusal, rpcError, text } from "./http";
import { homePage, ROBOTS_TXT } from "./page";
import { createServer } from "./server";
import { cleanIp, type Env } from "./upstream";

export type { Env };

// The entry module exports only the handler: workerd treats every named export as an entrypoint.

/** SDK diagnostics are dropped: they could carry request content. */
const quietLogger = { warn: () => {}, debug: () => {} };

async function serveMcp(req: Request, env: Env): Promise<Response> {
  const refused = originRefusal(req);
  if (refused) return refused;

  const ip = cleanIp(req.headers.get("CF-Connecting-IP"));
  if (env.RATE_LIMITER && ip && req.method === "POST") {
    const { success } = await env.RATE_LIMITER.limit({ key: `mcp:${ip}` });
    if (!success) {
      return rpcError(429, -32000, "Too many requests from this address. Wait 60 seconds and try again.", { "Retry-After": "60" });
    }
  }

  const handler = createMcpHandler(() => createServer({ env, ip }), {
    logger: quietLogger,
    onerror: (e) => console.error("mcp error:", e.name),
  });
  const res = await handler.fetch(req);
  // Belt and braces: this server never sets cookies, whatever a dependency does.
  if (res.headers.has("Set-Cookie")) {
    const h = new Headers(res.headers);
    h.delete("Set-Cookie");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
  return res;
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (url.pathname === "/mcp") return serveMcp(req, env);
    if (req.method !== "GET" && req.method !== "HEAD") return text("Method not allowed.\n", 405, "text/plain", { Allow: "GET, HEAD" });
    if (url.pathname === "/") return text(homePage(url.origin), 200, "text/html");
    if (url.pathname === "/robots.txt") return text(ROBOTS_TXT, 200, "text/plain");
    return text("Not found.\n", 404, "text/plain");
  },
};
