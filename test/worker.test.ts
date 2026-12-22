/**
 * End to end against the Worker's fetch handler, upstream mocked: both protocol eras through the official SDK
 * client, then the transport rules checked with raw HTTP.
 */
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "../src/index";
import { outputSchema } from "../src/tools/find_business_page";
import { sendOutput, startOutput } from "../src/tools/claim";
import { checkOutput, listsOutput, sendOutput as signupSendOutput, startOutput as signupStartOutput, statusOutput as signupStatusOutput } from "../src/tools/signup";
import {
  json, OK_BY_TAX_ID, SENT, SIGNUP_CHECK_OK, SIGNUP_DETAILS, SIGNUP_LISTS, SIGNUP_SENT, SIGNUP_START, SIGNUP_STATE, SIGNUP_TICKET, START_OPEN, STATUS_TICKET, TICKET,
} from "./fixtures";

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
  expect(tools.map((t) => t.name)).toEqual([
    "find_business_page", "start_business_page_claim", "send_claim_email", "verify_website_badge", "get_claim_status", "get_business_page_plans",
    "list_signup_options", "start_business_signup", "check_business_signup", "send_signup_email", "get_signup_status",
  ]);
  for (const tool of tools) {
    expect(tool.name.length).toBeLessThanOrEqual(64);
    expect(tool.title).toBeTruthy();
    expect(tool.description).toBeTruthy();
    expect(tool.outputSchema).toMatchObject({ type: "object" });
    expect(tool.inputSchema).toMatchObject({ type: "object", additionalProperties: false });
    // Every tool states all its annotations. Only the two that make an email leave are not read-only, and neither is
    // idempotent. They are also the only ones marked destructive: an email cannot be taken back, so a client asks first.
    // Nothing here deletes or overwrites; every tool reaches VreauEstimare.ro.
    const sendsEmail = tool.name === "send_claim_email" || tool.name === "send_signup_email";
    expect(tool.annotations?.title, tool.name).toBe(tool.title);
    expect(tool.annotations?.readOnlyHint, tool.name).toBe(!sendsEmail);
    expect(tool.annotations?.destructiveHint, tool.name).toBe(sendsEmail);
    expect(tool.annotations?.openWorldHint, tool.name).toBe(true);
    expect(typeof tool.annotations?.idempotentHint, tool.name).toBe("boolean");
    if (sendsEmail) expect(tool.annotations?.idempotentHint, tool.name).toBe(false);
  }
  expect(tools[0]!.annotations).toEqual({ title: "Find a business page on VreauEstimare.ro", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: true });
  const hints = Object.fromEntries(tools.map((t) => [t.name, [t.annotations?.readOnlyHint, t.annotations?.destructiveHint, t.annotations?.idempotentHint, t.annotations?.openWorldHint]]));
  expect(hints).toEqual({
    find_business_page: [true, false, true, true],
    start_business_page_claim: [true, false, true, true],
    send_claim_email: [false, true, false, true],
    verify_website_badge: [true, false, false, true],
    get_claim_status: [true, false, true, true],
    get_business_page_plans: [true, false, true, true],
    list_signup_options: [true, false, true, true],
    start_business_signup: [true, false, true, true],
    check_business_signup: [true, false, true, true],
    send_signup_email: [false, true, false, true],
    get_signup_status: [true, false, true, true],
  });
  // The sign-up and claim tools never speak of a price or a plan (only the plans tool does); the tools that take data about a
  // business say that only what the person gave is valid input, and the tool that sends an email is for after the person agreed.
  const signupNames = ["list_signup_options", "start_business_signup", "check_business_signup", "send_signup_email", "get_signup_status"];
  for (const tool of tools.filter((t) => t.name !== "get_business_page_plans")) {
    const text = `${tool.title} ${tool.description} ${JSON.stringify(tool.inputSchema)} ${JSON.stringify(tool.outputSchema)}`;
    if (signupNames.includes(tool.name)) expect(text, tool.name).not.toMatch(/price|plan|verified|lei\b/i);
  }
  const description = (name: string) => tools.find((t) => t.name === name)!.description!;
  for (const name of ["check_business_signup", "send_signup_email"]) expect(description(name), name).toMatch(/a phone number, an address or an email address that the person did not give is not valid input/i);
  expect(description("send_signup_email")).toMatch(/has agreed to the sending/);
  // A description says what the tool does and when to use it. It does not tell the assistant how to behave: that is in the
  // server instructions, in plain sight.
  for (const tool of tools) {
    expect(`${tool.description} ${JSON.stringify(tool.inputSchema)}`, tool.name).not.toMatch(/\bnever\b|\bdo not\b|\bdon't\b|\bask the person\b|\bshow the person\b|\bbefore calling\b|\byou must\b|\balways\b(?! finished)/i);
  }
  expect(description("send_signup_email")).toMatch(/goes only to the address the person gave/);
  expect(description("send_signup_email")).toMatch(/finished by a person at the business, in a browser/);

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

describe("the sign-up tools through the official SDK client", () => {
  it("list, start, check, send and state: JSON bodies with a nested details object, the declared client name, tickets only as inputs and outputs", async () => {
    const upstream = vi.fn(async (req: Request) => {
      const path = new URL(req.url).pathname;
      if (path === "/api/agent/inscriere/liste") return json(SIGNUP_LISTS);
      if (path === "/api/agent/inscriere/verifica") return json(SIGNUP_CHECK_OK);
      if (path === "/api/agent/inscriere/trimite") return json(SIGNUP_SENT);
      if (path === "/api/agent/inscriere/stare") return json(SIGNUP_STATE);
      return json(SIGNUP_START);
    });
    const env: Env = { PORTAL: { fetch: upstream }, PORTAL_KEY: "test-key" };
    const client = await connect(env, { pin: MODERN });
    const call = async (name: string, args: Record<string, unknown>) => {
      const r = await client.callTool({ name, arguments: args });
      expect(r.isError, name).toBeFalsy();
      return r.structuredContent;
    };

    expect(listsOutput.parse(await call("list_signup_options", {})).towns).toHaveLength(2);
    const start = signupStartOutput.parse(await call("start_business_signup", { tax_id: "RO9999999994" }));
    expect(start.ticket).toBe(SIGNUP_TICKET);
    const check = checkOutput.parse(await call("check_business_signup", { ticket: start.ticket, details: SIGNUP_DETAILS, email: "ana@exemplu.test" }));
    expect(check.valid).toBe(true);
    const sent = signupSendOutput.parse(await call("send_signup_email", { ticket: start.ticket, details: SIGNUP_DETAILS, email: "ana@exemplu.test" }));
    expect(sent.status_ticket).toBe(STATUS_TICKET);
    expect(signupStatusOutput.parse(await call("get_signup_status", { status_ticket: sent.status_ticket })).state).toBe("waiting_for_confirmation");

    const requests = upstream.mock.calls.map(([req]) => req);
    expect(requests.map((r) => [r.method, new URL(r.url).pathname])).toEqual([
      ["GET", "/api/agent/inscriere/liste"], ["POST", "/api/agent/inscriere"], ["POST", "/api/agent/inscriere/verifica"],
      ["POST", "/api/agent/inscriere/trimite"], ["GET", "/api/agent/inscriere/stare"],
    ]);
    expect(await requests[1]!.json()).toEqual({ cui: "9999999994", agent: "Example Client" });
    expect(await requests[3]!.json()).toEqual({ bilet: SIGNUP_TICKET, date: SIGNUP_DETAILS, email: "ana@exemplu.test" });
    expect(new URL(requests[4]!.url).searchParams.get("bilet")).toBe(STATUS_TICKET);
    expect(requests.every((r) => r.headers.get("X-Agent-Client-IP") === CLIENT_IP)).toBe(true);

    // A refusal arrives as a tool error with a next action and no ticket in it.
    upstream.mockImplementationOnce(async () => json({ ok: false, cod: "firma_are_pagina", eroare: "x" }, 409));
    const refused = await client.callTool({ name: "start_business_signup", arguments: { tax_id: "9999999994" } });
    expect(refused.isError).toBe(true);
    const error = JSON.parse((refused.content as Array<{ text: string }>)[0]!.text).error;
    expect(error.code).toBe("business_has_page");
    expect(error.next_action).toContain("find_business_page");
    expect(JSON.stringify(error)).not.toContain(SIGNUP_TICKET);

    // A field the site does not take, such as accepting the Terms, is refused before anything is sent.
    const before = upstream.mock.calls.length;
    const extra = await client.callTool({ name: "send_signup_email", arguments: { ticket: SIGNUP_TICKET, details: { ...SIGNUP_DETAILS, terms_accepted: "da" }, email: "ana@exemplu.test" } }).catch((e: unknown) => ({ isError: true, e }));
    expect(extra.isError).toBe(true);
    expect(upstream).toHaveBeenCalledTimes(before);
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
    for (const name of ["list_signup_options", "start_business_signup", "check_business_signup", "send_signup_email", "get_signup_status"]) expect(html).toContain(`<code>${name}</code>`);
    expect(html).toContain("<code>send_signup_email</code> (writes)");
    expect(html).toContain(`${BASE}/mcp`);
    expect(html).toContain('<a href="https://vreauestimare.ro/">https://vreauestimare.ro/</a>');
    expect(html).toContain("https://vreauestimare.ro/ghiduri/inscriere-firma/");
    expect(html).toContain('<a href="https://vreauestimare.ro/politica-confidentialitate/#asistenti-ai">');
    expect(html).toContain('<a href="https://glama.ai/mcp/connectors/ro.vreauestimare/pentru-firme">');
  });
  it("official deployment: the root of the server's own address redirects to the home page on the site's domain", async () => {
    const res = await serve(new Request("https://mcp.vreauestimare.ro/", { redirect: "manual" }), {});
    expect(res.status).toBe(301);
    expect(res.headers.get("Location")).toBe("https://vreauestimare.ro/mcp/");
  });
  it("official deployment: serves the home page on the site's domain, with its canonical address and the real endpoint", async () => {
    const res = await serve(new Request("https://vreauestimare.ro/mcp/"), {});
    expect(res.status).toBe(200);
    expect(res.headers.get("Content-Security-Policy")).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="https://vreauestimare.ro/mcp/">');
    expect(html).toContain("<code>https://mcp.vreauestimare.ro/mcp</code>");
    expect(html).toContain("<code>find_business_page</code>");
    // Search engines and link previews: one description, Open Graph, and schema.org data that parses.
    const description = /<meta name="description" content="([^"]+)">/.exec(html)?.[1] ?? "";
    expect(description.length).toBeGreaterThan(50);
    expect(description.length).toBeLessThanOrEqual(200);
    expect(html).toContain('<meta property="og:url" content="https://vreauestimare.ro/mcp/">');
    const ld = JSON.parse(/<script type="application\/ld\+json">(.+?)<\/script>/.exec(html)?.[1] ?? "null");
    expect(ld["@type"]).toBe("SoftwareApplication");
    expect(ld.url).toBe("https://vreauestimare.ro/mcp/");
    expect(ld.sameAs).toEqual(["https://github.com/vreauestimare/vreauestimare-mcp"]);
    expect(Object.keys(ld)).not.toContain("offers");
    expect(Object.keys(ld)).not.toContain("aggregateRating");
    const bare = await serve(new Request("https://vreauestimare.ro/mcp", { redirect: "manual" }), {});
    expect(bare.status).toBe(301);
    expect(bare.headers.get("Location")).toBe("https://vreauestimare.ro/mcp/");
    // A directory's tracking parameter must not break the page.
    expect((await serve(new Request("https://vreauestimare.ro/mcp/?ref=example"), {})).status).toBe(200);
  });
  it("never serves the MCP endpoint on the site's domain", async () => {
    const init = { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) };
    for (const path of ["/mcp", "/mcp/"]) {
      const res = await serve(new Request(`https://vreauestimare.ro${path}`, init), {});
      expect(res.status).toBe(405);
      expect(res.headers.get("Content-Type")).toContain("text/plain");
    }
    expect((await serve(new Request("https://vreauestimare.ro/"), {})).status).toBe(404);
    const proof = await serve(new Request("https://vreauestimare.ro/.well-known/mcptry-verify.txt"), {});
    expect(proof.status).toBe(200);
    expect(proof.headers.get("Content-Type")).toContain("text/plain");
    expect(await proof.text()).toMatch(/^mcptry-verify=[A-Za-z0-9]+\n$/);
    expect((await serve(new Request("https://vreauestimare.ro/.well-known/other.txt"), {})).status).toBe(404);
    expect((await serve(new Request("https://vreauestimare.ro/mcp/x"), {})).status).toBe(404);
  });
  it("serves robots.txt and 404 elsewhere, including /.well-known/ for now", async () => {
    expect(await (await serve(new Request(`${BASE}/robots.txt`), {})).text()).toContain("Disallow: /mcp");
    const icon = await serve(new Request(`${BASE}/favicon.ico`, { redirect: "manual" }), {});
    expect(icon.status).toBe(301);
    expect(icon.headers.get("Location")).toBe("https://vreauestimare.ro/favicon.ico");
    expect((await serve(new Request(`${BASE}/.well-known/mcp-registry-auth`), {})).status).toBe(404);
  });
  it("serves the same tools without the plans tool at /mcp/core", async () => {
    const list = async (path: string) => {
      const res = await serve(new Request(`${BASE}${path}`, { method: "POST", headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }), {});
      expect(res.status).toBe(200);
      const text = await res.text();
      const body = JSON.parse(text.slice(text.indexOf("{"))) as { result: { tools: { name: string; description: string }[] } };
      return body.result.tools;
    };
    const all = await list("/mcp");
    const core = await list("/mcp/core");
    expect(all.map((t) => t.name)).toContain("get_business_page_plans");
    expect(core.map((t) => t.name)).toEqual(all.map((t) => t.name).filter((n) => n !== "get_business_page_plans"));
    for (const t of core) expect(`${t.name} ${t.description}`).not.toMatch(/\b(plans?|prices?|paid|free)\b/i);
    expect((await serve(new Request(`${BASE}/mcp/core/x`), {})).status).toBe(404);
  });
  it("serves the ChatGPT directory's domain proof on the official address only", async () => {
    const proof = await serve(new Request(`${BASE}/.well-known/openai-apps-challenge`), {});
    expect(proof.status).toBe(200);
    expect(proof.headers.get("Content-Type")).toContain("text/plain");
    expect(await proof.text()).toMatch(/^[A-Za-z0-9_-]{20,}$/);
    const own = await serve(new Request("https://mcp.example.org/.well-known/openai-apps-challenge"), { PUBLIC_ORIGIN: "https://mcp.example.org" });
    expect(own.status).toBe(404);
    expect((await serve(new Request("https://vreauestimare.ro/.well-known/openai-apps-challenge"), {})).status).toBe(404);
  });
});

describe("entry module", () => {
  it("exports only the default handler (workerd treats named exports as entrypoints)", async () => {
    expect(Object.keys(await import("../src/index"))).toEqual(["default"]);
  });
});
