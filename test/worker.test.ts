/**
 * End to end against the Worker's fetch handler, upstream mocked: both protocol eras through the official SDK
 * client, then the transport rules checked with raw HTTP.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { outputSchema } from "../src/tools/find_business_page";
import { sendOutput, startOutput } from "../src/tools/claim";
import { json, OK_BY_TAX_ID, SENT, START_OPEN, TICKET } from "./fixtures";

const BASE = "https://mcp.example.test";
const CLIENT_IP = "203.0.113.9";
const MODERN = "2026-07-28";
const LEGACY = "2025-11-25";

/** Every response the Worker produced in a test, to check headers across all of them. */
let seen: Response[] = [];

afterEach(() => {
  vi.unstubAllGlobals();
  seen = [];
});

async function serve(req: Request, env: Env): Promise<Response> {
  const res = await worker.fetch(req, env);
  seen.push(res.clone());
  return res;
}

/** The SDK client's fetch, routed into the Worker as if it came through Cloudflare from CLIENT_IP. */
function workerFetch(env: Env) {
  return async (input: string | URL | Request, init?: RequestInit) => {
    const req = new Request(input, init);
    const h = new Headers(req.headers);
    h.set("CF-Connecting-IP", CLIENT_IP);
    return serve(new Request(req, { headers: h }), env);
  };
}

function bindingEnv() {
  const upstream = vi.fn(async (_req: Request) => json(OK_BY_TAX_ID));
  const env: Env = { PORTAL: { fetch: upstream }, PORTAL_KEY: "test-key" };
  return { env, upstream };
}

async function connect(env: Env, mode: "legacy" | "auto" | { pin: string }) {
  const client = new Client({ name: "Example Client", version: "1.0.0" }, { versionNegotiation: { mode } });
  const transport = new StreamableHTTPClientTransport(new URL(`${BASE}/mcp`), { fetch: workerFetch(env) });
  await client.connect(transport);
  return client;
}

async function exerciseEra(mode: "legacy" | { pin: string }) {
  const { env, upstream } = bindingEnv();
  const client = await connect(env, mode);

  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name)).toEqual(["find_business_page", "start_business_page_claim", "send_claim_email", "verify_website_badge", "get_claim_status", "get_business_page_plans"]);
  for (const tool of tools) {
    expect(tool.name.length).toBeLessThanOrEqual(64);
    expect(tool.title).toBeTruthy();
    expect(tool.description).toBeTruthy();
    expect(tool.outputSchema).toMatchObject({ type: "object" });
    expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    // Only the tool that makes an email leave is not read-only; nothing here deletes or overwrites.
    expect(tool.annotations?.readOnlyHint, tool.name).toBe(tool.name !== "send_claim_email");
    expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
    expect(tool.annotations?.openWorldHint, tool.name).toBe(true);
  }
  expect(tools[0]!.annotations).toEqual({ readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });

  const result = await client.callTool({ name: "find_business_page", arguments: { tax_id: "RO9999999994" } });
  expect(result.isError).toBeFalsy();
  expect(outputSchema.safeParse(result.structuredContent).success).toBe(true);
  const textBlock = (result.content as Array<{ type: string; text: string }>)[0]!;
  expect(textBlock.type).toBe("text");
  expect(JSON.parse(textBlock.text)).toEqual(result.structuredContent);

  expect(upstream).toHaveBeenCalledTimes(1);
  const sent = upstream.mock.calls[0]![0];
  expect(new URL(sent.url).searchParams.get("cui")).toBe("9999999994");
  expect(sent.headers.get("X-Agent-Client-IP")).toBe(CLIENT_IP);
  expect(sent.headers.get("X-Agent-Proxy-Key")).toBe("test-key");
  const info = { era: client.getProtocolEra(), version: client.getNegotiatedProtocolVersion(), server: client.getServerVersion() };
  await client.close();
  return { info, sent };
}

describe("protocol eras through the official SDK client", () => {
  it("serves a 2026-07-28 client (no initialize, per-request metadata)", async () => {
    const { info, sent } = await exerciseEra({ pin: MODERN });
    expect(info.era).toBe("modern");
    expect(info.version).toBe(MODERN);
    // The self-reported client name travels as a declared agent name.
    expect(sent.headers.get("X-Agent-Client")).toBe("Example Client");
  });

  it("serves a legacy client that sends initialize", async () => {
    const { info, sent } = await exerciseEra("legacy");
    expect(info.era).toBe("legacy");
    expect(info.version).toBe(LEGACY);
    expect(info.server?.name).toBe("vreauestimare-pentru-firme");
    // Stateless legacy serving: clientInfo arrived only with initialize, a separate request, so no name is sent.
    expect(sent.headers.get("X-Agent-Client")).toBeNull();
  });

  it("lands on the modern era when the client negotiates automatically", async () => {
    const { env } = bindingEnv();
    const client = await connect(env, "auto");
    const era = client.getProtocolEra();
    await client.close();
    expect(era).toBe("modern");
  });

  it("returns tool errors with a next action, and refuses a phone number without calling upstream", async () => {
    const { env, upstream } = bindingEnv();
    const client = await connect(env, { pin: MODERN });
    const r = await client.callTool({ name: "find_business_page", arguments: { name: "0722 123 456", town: "Iași" } });
    expect(r.isError).toBe(true);
    const err = JSON.parse((r.content as Array<{ text: string }>)[0]!.text).error;
    expect(err.code).toBe("invalid_name");
    expect(err.next_action).toBeTruthy();
    expect(upstream).not.toHaveBeenCalled();

    upstream.mockImplementationOnce(async () => json({ ok: false, cod: "prea_multe_cereri", eroare: "x" }, 429, { "Retry-After": "300" }));
    const limited = await client.callTool({ name: "find_business_page", arguments: { tax_id: "9999999994" } });
    expect(limited.isError).toBe(true);
    expect(JSON.parse((limited.content as Array<{ text: string }>)[0]!.text).error).toMatchObject({ code: "rate_limited", retry_after_seconds: 300 });
    await client.close();
  });

  it("works in public mode (no binding): plain fetch, no key, no client address sent", async () => {
    const f = vi.fn(async () => json(OK_BY_TAX_ID));
    vi.stubGlobal("fetch", f);
    const client = await connect({}, { pin: MODERN });
    const r = await client.callTool({ name: "find_business_page", arguments: { tax_id: "9999999994" } });
    expect(r.isError).toBeFalsy();
    const [, init] = f.mock.calls[0]! as unknown as [string, RequestInit];
    const h = new Headers(init.headers);
    expect(h.get("X-Agent-Proxy-Key")).toBeNull();
    expect(h.get("X-Agent-Client-IP")).toBeNull();
    await client.close();
  });

  it("never sets a cookie", async () => {
    await exerciseEra({ pin: MODERN });
    await exerciseEra("legacy");
    expect(seen.length).toBeGreaterThan(4);
    for (const r of seen) expect(r.headers.get("Set-Cookie")).toBeNull();
  });
});

/** A raw 2026-07-28 request with its mirrored headers. */
function modernRequest(method: string, params: Record<string, unknown>, headers: Record<string, string> = {}, extra: RequestInit = {}) {
  const body = {
    jsonrpc: "2.0",
    id: 1,
    method,
    params: {
      ...params,
      _meta: {
        "io.modelcontextprotocol/protocolVersion": MODERN,
        "io.modelcontextprotocol/clientInfo": { name: "raw-test", version: "0" },
        "io.modelcontextprotocol/clientCapabilities": {},
      },
    },
  };
  const h: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json, text/event-stream",
    "MCP-Protocol-Version": MODERN,
    "Mcp-Method": method,
    ...headers,
  };
  return new Request(`${BASE}/mcp`, { method: "POST", headers: h, body: JSON.stringify(body), ...extra });
}

describe("the claim tools through the official SDK client", () => {
  it("start, then the email: JSON bodies to the claim routes, with the declared client name and the client's address", async () => {
    const upstream = vi.fn(async (req: Request) => (new URL(req.url).pathname.endsWith("/email") ? json(SENT) : json(START_OPEN)));
    const env: Env = { PORTAL: { fetch: upstream }, PORTAL_KEY: "test-key" };
    const client = await connect(env, { pin: MODERN });

    const started = await client.callTool({ name: "start_business_page_claim", arguments: { claim_url: "https://cont.vreauestimare.ro/revendica/123?src=asistent" } });
    expect(started.isError).toBeFalsy();
    const start = startOutput.parse(started.structuredContent);
    expect(start.ticket).toBe(TICKET);
    const first = upstream.mock.calls[0]![0];
    expect([first.method, new URL(first.url).pathname, first.headers.get("Content-Type")]).toEqual(["POST", "/api/agent/revendicare", "application/json"]);
    expect(await first.json()).toEqual({ firma: "https://cont.vreauestimare.ro/revendica/123?src=asistent", agent: "Example Client" });
    expect(first.headers.get("X-Agent-Client-IP")).toBe(CLIENT_IP);

    const sent = await client.callTool({ name: "send_claim_email", arguments: { ticket: start.ticket!, email: "office@exemplu.test" } });
    expect(sent.isError).toBeFalsy();
    expect(sendOutput.parse(sent.structuredContent).sent_to).toBe("o***@exemplu.test");
    const second = upstream.mock.calls[1]![0];
    expect(new URL(second.url).pathname).toBe("/api/agent/revendicare/email");
    expect(await second.json()).toEqual({ bilet: TICKET, email: "office@exemplu.test" });

    // An argument the tool does not take is refused before anything is sent.
    const extra = await client.callTool({ name: "get_claim_status", arguments: { ticket: TICKET, accept_terms: true } }).catch((e: unknown) => ({ isError: true, e }));
    expect(extra.isError).toBe(true);
    expect(upstream).toHaveBeenCalledTimes(2);
    await client.close();
  });
});

describe("transport rules over raw HTTP", () => {
  it("answers server/discover with the current revision and the server's name", async () => {
    const res = await serve(modernRequest("server/discover", {}), {});
    expect(res.status).toBe(200);
    const body = (await res.json()) as { result: { supportedVersions: string[]; _meta: Record<string, { name: string }> } };
    expect(body.result.supportedVersions).toContain(MODERN);
    expect(body.result._meta["io.modelcontextprotocol/serverInfo"]!.name).toBe("vreauestimare-pentru-firme");
  });

  it("refuses an Mcp-Name header that does not match the body (400, HeaderMismatch -32020)", async () => {
    const { env, upstream } = bindingEnv();
    const req = modernRequest("tools/call", { name: "find_business_page", arguments: { tax_id: "9999999994" } }, { "Mcp-Name": "another_tool" });
    const res = await serve(req, env);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32020);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses an Mcp-Method header that does not match the body, and a missing Mcp-Name", async () => {
    const a = await serve(modernRequest("tools/list", {}, { "Mcp-Method": "tools/call" }), {});
    expect(a.status).toBe(400);
    expect(((await a.json()) as { error: { code: number } }).error.code).toBe(-32020);
    const b = await serve(modernRequest("tools/call", { name: "find_business_page", arguments: { tax_id: "9999999994" } }), {});
    expect(b.status).toBe(400);
    expect(((await b.json()) as { error: { code: number } }).error.code).toBe(-32020);
  });

  it("accepts a matching tools/call", async () => {
    const { env } = bindingEnv();
    const req = modernRequest("tools/call", { name: "find_business_page", arguments: { tax_id: "9999999994" } }, { "Mcp-Name": "find_business_page" });
    const res = await serve(req, env);
    expect(res.status).toBe(200);
  });

  it("serves a legacy initialize with no MCP headers", async () => {
    const res = await serve(
      new Request(`${BASE}/mcp`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" },
        body: JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: LEGACY, capabilities: {}, clientInfo: { name: "old-client", version: "1" } },
        }),
      }),
      {},
    );
    expect(res.status).toBe(200);
    const text = await res.text();
    expect(text).toContain(LEGACY);
    expect(text).toContain('"listChanged":false');
    expect(res.headers.get("Mcp-Session-Id")).toBeNull();
  });

  it("answers GET and DELETE on /mcp with 405", async () => {
    expect((await serve(new Request(`${BASE}/mcp`, { headers: { Accept: "text/event-stream" } }), {})).status).toBe(405);
    expect((await serve(new Request(`${BASE}/mcp`, { method: "DELETE" }), {})).status).toBe(405);
  });
});

describe("Origin rules", () => {
  const discover = (origin?: string) => modernRequest("server/discover", {}, origin ? { Origin: origin } : {});

  it("accepts a request with no Origin", async () => {
    expect((await serve(discover(), {})).status).toBe(200);
  });
  it("accepts this server's own public origin, the configured one or the official default", async () => {
    expect((await serve(discover(BASE), { PUBLIC_ORIGIN: BASE })).status).toBe(200);
    expect((await serve(discover("https://mcp.vreauestimare.ro"), {})).status).toBe(200);
  });
  it("compares the whole origin with the configured value, never with the request's own Host", async () => {
    // The request's host is mcp.example.test, but no PUBLIC_ORIGIN says so: a rebinding page cannot vouch for itself.
    expect((await serve(discover(BASE), {})).status).toBe(403);
    expect((await serve(discover("http://mcp.vreauestimare.ro"), {})).status).toBe(403);
    expect((await serve(discover("https://mcp.vreauestimare.ro:8443"), {})).status).toBe(403);
    expect((await serve(discover("https://evil.mcp.vreauestimare.ro"), {})).status).toBe(403);
  });
  it("refuses another site's origin and the null origin with 403", async () => {
    const res = await serve(discover("https://evil.example"), {});
    expect(res.status).toBe(403);
    expect(((await res.json()) as { error: { code: number } }).error).toBeTruthy();
    expect((await serve(discover("null"), {})).status).toBe(403);
  });
});

describe("own rate limit binding", () => {
  it("answers 429 with Retry-After when the binding refuses", async () => {
    const env: Env = { RATE_LIMITER: { limit: vi.fn(async () => ({ success: false })) } };
    const req = modernRequest("server/discover", {}, { "CF-Connecting-IP": CLIENT_IP });
    const res = await serve(req, env);
    expect(res.status).toBe(429);
    expect(res.headers.get("Retry-After")).toBe("60");
    expect(env.RATE_LIMITER!.limit).toHaveBeenCalledWith({ key: `mcp:${CLIENT_IP}` });
  });
  it("counts an IPv6 client by its /64 network", async () => {
    const env: Env = { RATE_LIMITER: { limit: vi.fn(async () => ({ success: true })) } };
    await serve(modernRequest("server/discover", {}, { "CF-Connecting-IP": "2001:db8:12:3400:aaaa:bbbb:cccc:dddd" }), env);
    await serve(modernRequest("server/discover", {}, { "CF-Connecting-IP": "2001:0db8:0012:3400::1" }), env);
    expect(env.RATE_LIMITER!.limit).toHaveBeenNthCalledWith(1, { key: "mcp:2001:db8:12:3400::/64" });
    expect(env.RATE_LIMITER!.limit).toHaveBeenNthCalledWith(2, { key: "mcp:2001:db8:12:3400::/64" });
  });
});

describe("one small message per HTTP request", () => {
  const post = (body: string, headers: Record<string, string> = {}) =>
    new Request(`${BASE}/mcp`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers }, body });
  const call = (id: number) => ({ jsonrpc: "2.0", id, method: "tools/call", params: { name: "find_business_page", arguments: { tax_id: "9999999994" } } });

  it("refuses a JSON-RPC batch before anything runs: no call to the API, whatever the protocol era", async () => {
    const { env, upstream } = bindingEnv();
    const res = await serve(post(JSON.stringify(Array.from({ length: 50 }, (_, i) => call(i + 1)))), env);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32600);
    expect(upstream).not.toHaveBeenCalled();
    const one = await serve(post(JSON.stringify([call(1)]), { "MCP-Protocol-Version": "2025-03-26" }), env);
    expect(one.status).toBe(400);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a body over 16 KiB, by its declared length or its real one", async () => {
    const { env, upstream } = bindingEnv();
    const big = JSON.stringify({ ...call(1), padding: "x".repeat(20_000) });
    expect((await serve(post(big), env)).status).toBe(413);
    expect((await serve(post("{}", { "Content-Length": "999999" }), env)).status).toBe(413);
    expect(upstream).not.toHaveBeenCalled();
  });

  it("refuses a body that is not JSON", async () => {
    const res = await serve(post("not json"), {});
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32700);
  });

  it("has no subscription stream: subscriptions/listen is method not found", async () => {
    const res = await serve(modernRequest("subscriptions/listen", {}), {});
    expect(res.status).toBe(404);
    expect(res.headers.get("Content-Type")).toContain("application/json");
    expect(((await res.json()) as { error: { code: number } }).error.code).toBe(-32601);
  });
});

describe("other routes", () => {
  it("serves the home page with the tool list and the links", async () => {
    const res = await serve(new Request(`${BASE}/`), { PUBLIC_ORIGIN: BASE });
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Type")).toContain("text/html");
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain("find_business_page");
    expect(html).toContain(`${BASE}/mcp`);
    expect(html).toContain("https://vreauestimare.ro/ghiduri/inscriere-firma/");
  });
  it("serves robots.txt and 404 elsewhere, including /.well-known/ for now", async () => {
    expect(await (await serve(new Request(`${BASE}/robots.txt`), {})).text()).toContain("Disallow: /mcp");
    expect((await serve(new Request(`${BASE}/.well-known/mcp-registry-auth`), {})).status).toBe(404);
  });
});

describe("entry module", () => {
  it("exports only the default handler (workerd treats named exports as entrypoints)", async () => {
    expect(Object.keys(await import("../src/index"))).toEqual(["default"]);
  });
});
