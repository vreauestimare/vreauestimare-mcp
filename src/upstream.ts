/**
 * The one place this server calls the VreauEstimare.ro API.
 *
 * Two modes, chosen by configuration only:
 *
 * - Public (default, and what a self-hosted copy uses): a plain `fetch()` to the public API. No secret is needed.
 *   The API sees the address of whatever runs this server, so every user of one deployment shares that address's
 *   rate limit.
 * - Service binding (the official deployment): when both the `PORTAL` service binding and the `PORTAL_KEY` secret
 *   are configured, the request goes through the binding and carries the key plus the MCP client's own IP address,
 *   so the API can apply its per-address limit to each client instead of to this server.
 *
 * Nothing here logs the request or its parameters.
 */
import { SERVER_VERSION, UPSTREAM_BASE } from "./meta";

export type Env = {
  /** Service binding to the API's Worker. Optional. */
  PORTAL?: { fetch: (request: Request) => Promise<Response> };
  /** Shared secret proving to the API that this server forwarded the client address. Optional, never in the repo. */
  PORTAL_KEY?: string;
  /** This server's own public origin, for the Origin check. Optional: the official deployment's is the default. */
  PUBLIC_ORIGIN?: string;
  /** Cloudflare rate limiting binding for this server's own per-address limit. Optional. */
  RATE_LIMITER?: { limit: (options: { key: string }) => Promise<{ success: boolean }> };
};

/** Who is asking: both values come from the incoming request and are passed on as declared, never trusted. */
export type Caller = { ip?: string; clientName?: string };

export const UPSTREAM_TIMEOUT_MS = 10_000;
export const USER_AGENT = `vreauestimare-mcp/${SERVER_VERSION}`;

/** Header names agreed with the API. The API trusts X-Agent-Client-IP only together with the right key. */
export const HEADER_PROXY_KEY = "X-Agent-Proxy-Key";
export const HEADER_CLIENT_IP = "X-Agent-Client-IP";
export const HEADER_CLIENT_NAME = "X-Agent-Client";

/** A self-reported client name as a header value: only [A-Za-z0-9 ._-], at most 40 characters, or undefined. */
export function cleanClientName(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const s = raw.replace(/[^A-Za-z0-9 ._-]/g, "").replace(/\s+/g, " ").trim().slice(0, 40).trim();
  return s || undefined;
}

/** An IPv4 or IPv6 address as Cloudflare puts it in CF-Connecting-IP, or undefined. */
export function cleanIp(raw: string | null | undefined): string | undefined {
  if (!raw) return undefined;
  const s = raw.trim();
  if (/^(\d{1,3}\.){3}\d{1,3}$/.test(s)) return s;
  if (s.length <= 45 && s.includes(":") && /^[0-9A-Fa-f:.]+$/.test(s)) return s;
  return undefined;
}

/**
 * The key a per-address limit counts under: an IPv4 address as is, an IPv6 address by its /64 network (one line or
 * server holds a whole /64, so a limit on the full address would limit nothing).
 */
export function rateKey(ip: string): string {
  if (!ip.includes(":")) return ip;
  const [head = "", tail = ""] = ip.split("::");
  const left = head ? head.split(":") : [];
  const right = ip.includes("::") && tail ? tail.split(":") : [];
  const groups = ip.includes("::") ? [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right] : left;
  return groups.slice(0, 4).map((g) => g.toLowerCase().replace(/^0+(?=.)/, "")).join(":") + "::/64";
}

export function bindingMode(env: Env): boolean {
  return Boolean(env.PORTAL && env.PORTAL_KEY);
}

/**
 * GET `path` (with `params`) on the API, or POST `body` to it as JSON when one is given, and return the raw response.
 * Throws only on network failure or timeout; HTTP error statuses come back as responses for the caller to map.
 */
export async function callUpstream(
  env: Env,
  path: string,
  params: Record<string, string>,
  caller: Caller,
  body?: Record<string, string | Record<string, string>>,
): Promise<Response> {
  const url = new URL(path, UPSTREAM_BASE);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

  const headers = new Headers({ Accept: "application/json", "User-Agent": USER_AGENT });
  if (caller.clientName) headers.set(HEADER_CLIENT_NAME, caller.clientName);

  const init: RequestInit = { method: "GET", headers, redirect: "manual", signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) };
  if (body) {
    headers.set("Content-Type", "application/json");
    init.method = "POST";
    init.body = JSON.stringify(body);
  }

  if (bindingMode(env)) {
    headers.set(HEADER_PROXY_KEY, env.PORTAL_KEY!);
    if (caller.ip) headers.set(HEADER_CLIENT_IP, caller.ip);
    return env.PORTAL!.fetch(new Request(url.toString(), init));
  }
  return fetch(url.toString(), init);
}
