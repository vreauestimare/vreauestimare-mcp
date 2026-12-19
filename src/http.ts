export function text(body: string, status: number, type: string, extra: Record<string, string> = {}): Response {
  return new Response(body, {
    status,
    headers: { "Content-Type": `${type}; charset=utf-8`, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", ...extra },
  });
}

/** A JSON-RPC error with no id, as the transport spec allows for refusals before dispatch. */
export function rpcError(status: number, code: number, message: string, extra: Record<string, string> = {}): Response {
  return text(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code, message } }), status, "application/json", extra);
}

/**
 * Requests without an Origin header (every non-browser MCP client) pass. A browser request passes only from this
 * server's own public origin, compared whole (scheme, host and port) against a configured value, never against the
 * request's own Host header; any other origin, including "null", gets 403 (DNS-rebinding and cross-site protection,
 * as the transport spec asks).
 */
export function originRefusal(req: Request, publicOrigin: string): Response | undefined {
  const origin = req.headers.get("Origin");
  if (origin === null || origin === "") return undefined;
  return origin === publicOrigin ? undefined : rpcError(403, -32000, "Origin not allowed.");
}
