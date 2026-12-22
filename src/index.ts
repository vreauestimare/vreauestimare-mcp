/**
 * The Worker: `/mcp` (MCP over Streamable HTTP, both protocol eras, stateless), `/` (a short page), `/robots.txt`,
 * `/favicon.ico` (a redirect to the site's icon).
 * No authentication, no cookies, no storage, no logging of request content.
 */
import { createMcpHandler } from "@modelcontextprotocol/server";
import { originRefusal, rpcError, text } from "./http";
import { CORE_MCP_PATH, HOME_URL, MCPTRY_PROOF, MCPTRY_PROOF_PATH, OPENAI_APPS_CHALLENGE, OPENAI_APPS_CHALLENGE_PATH, PUBLIC_ORIGIN } from "./meta";
import { homePage, ROBOTS_TXT } from "./page";
import { createServer } from "./server";
import { cleanIp, rateKey, type Env } from "./upstream";

/** A request to this server is one small JSON-RPC message: anything larger is refused before it is parsed. */
const MAX_BODY_BYTES = 16 * 1024;

export type { Env };

// The entry module exports only the handler: workerd treats every named export as an entrypoint.

/** SDK diagnostics are dropped: they could carry request content. */
const quietLogger = { warn: () => {}, debug: () => {} };

async function serveMcp(req: Request, env: Env, core = false): Promise<Response> {
  const refused = originRefusal(req, env.PUBLIC_ORIGIN || PUBLIC_ORIGIN);
  if (refused) return refused;

  const ip = cleanIp(req.headers.get("CF-Connecting-IP"));
  if (env.RATE_LIMITER && ip && req.method === "POST") {
    const { success } = await env.RATE_LIMITER.limit({ key: `mcp:${rateKey(ip)}` });
    if (!success) {
      return rpcError(429, -32000, "Too many requests from this address. Wait 60 seconds and try again.", { "Retry-After": "60" });
    }
  }

  let forward = req;
  if (req.method === "POST") {
    // One message per HTTP request, read here so the rules below hold whatever the SDK accepts:
    // - a size cap before anything is parsed;
    // - no JSON-RPC batch (an array): older protocol revisions allowed it, and each element would be one more call to
    //   the API behind a single count of the per-address limit;
    // - no subscription stream: nothing on this server ever changes, and an open stream would only hold a connection.
    if (Number(req.headers.get("Content-Length") ?? "0") > MAX_BODY_BYTES) return rpcError(413, -32600, "Request body too large.");
    const raw = await req.text();
    if (new TextEncoder().encode(raw).length > MAX_BODY_BYTES) return rpcError(413, -32600, "Request body too large.");
    let message: unknown;
    try {
      message = JSON.parse(raw);
    } catch {
      return rpcError(400, -32700, "The request body is not valid JSON.");
    }
    if (Array.isArray(message)) return rpcError(400, -32600, "Batch requests are not supported: send one JSON-RPC message per HTTP request.");
    const method = (message as { method?: unknown } | null)?.method;
    if (method === "subscriptions/listen" || req.headers.get("Mcp-Method") === "subscriptions/listen") {
      return rpcError(404, -32601, "Method not found: this server has no subscriptions.");
    }
    forward = new Request(req, { body: raw });
  }

  const handler = createMcpHandler(() => createServer({ env, ip }, core), {
    logger: quietLogger,
    onerror: (e) => console.error("mcp error:", e.name),
    maxRequestBodySize: MAX_BODY_BYTES,
  });
  const res = await handler.fetch(forward);
  // Belt and braces: this server never sets cookies, whatever a dependency does.
  if (res.headers.has("Set-Cookie")) {
    const h = new Headers(res.headers);
    h.delete("Set-Cookie");
    return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h });
  }
  return res;
}

const HOME = new URL(HOME_URL);

function page(html: string): Response {
  return text(html, 200, "text/html", {
    "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  });
}

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    // Official deployment: the site's own domain routes a few exact paths here (wrangler.toml): the home page and one ownership proof file.
    // The MCP endpoint is never served on that domain.
    if (url.hostname === HOME.hostname) {
      if (req.method !== "GET" && req.method !== "HEAD") return text("Method not allowed.\n", 405, "text/plain", { Allow: "GET, HEAD" });
      if (url.pathname === HOME.pathname) return page(homePage(PUBLIC_ORIGIN, HOME_URL));
      if (url.pathname + "/" === HOME.pathname) return Response.redirect(HOME_URL, 301);
      if (url.pathname === MCPTRY_PROOF_PATH) return text(MCPTRY_PROOF + "\n", 200, "text/plain");
      return text("Not found.\n", 404, "text/plain");
    }
    if (url.pathname === "/mcp") return serveMcp(req, env);
    if (url.pathname === CORE_MCP_PATH) return serveMcp(req, env, true);
    if (req.method !== "GET" && req.method !== "HEAD") return text("Method not allowed.\n", 405, "text/plain", { Allow: "GET, HEAD" });
    if (url.pathname === "/") {
      // A self-hosted copy (PUBLIC_ORIGIN set) serves the page here; the official deployment sends readers to HOME_URL.
      if (!env.PUBLIC_ORIGIN) return Response.redirect(HOME_URL, 301);
      return page(homePage(env.PUBLIC_ORIGIN));
    }
    if (url.pathname === "/robots.txt") return text(ROBOTS_TXT, 200, "text/plain");
    // Official deployment only: a public proof that this address belongs to the publisher of the ChatGPT plugin.
    if (url.pathname === OPENAI_APPS_CHALLENGE_PATH && !env.PUBLIC_ORIGIN) return text(OPENAI_APPS_CHALLENGE, 200, "text/plain");
    // Clients and directories show the icon found at the server's address: it is the site's own icon.
    if (url.pathname === "/favicon.ico") return Response.redirect("https://vreauestimare.ro/favicon.ico", 301);
    return text("Not found.\n", 404, "text/plain");
  },
};
