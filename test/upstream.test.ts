import { afterEach, describe, expect, it, vi } from "vitest";
import { callUpstream, cleanClientName, cleanIp } from "../src/upstream";
import { json, OK_EMPTY } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const lastRequest = (f: ReturnType<typeof vi.fn>): { url: string; headers: Headers } => {
  const [input, init] = f.mock.calls.at(-1)!;
  if (input instanceof Request) return { url: input.url, headers: input.headers };
  return { url: String(input), headers: new Headers(init?.headers) };
};

describe("callUpstream", () => {
  it("uses a plain public fetch with no key and no client address when no binding is configured", async () => {
    const f = vi.fn(async () => json(OK_EMPTY));
    vi.stubGlobal("fetch", f);
    await callUpstream({}, "/api/agent/firme", { nume: "Exemplu SRL", oras: "Iași" }, { ip: "203.0.113.7", clientName: "Example Client" });
    const r = lastRequest(f);
    expect(r.url).toBe("https://cont.vreauestimare.ro/api/agent/firme?nume=Exemplu+SRL&oras=Ia%C8%99i");
    expect(r.headers.get("X-Agent-Client")).toBe("Example Client");
    expect(r.headers.get("X-Agent-Proxy-Key")).toBeNull();
    expect(r.headers.get("X-Agent-Client-IP")).toBeNull();
    expect(r.headers.get("Cookie")).toBeNull();
  });

  it("uses the service binding with the key and the client address when both are configured", async () => {
    const global = vi.fn();
    vi.stubGlobal("fetch", global);
    const binding = vi.fn(async (_req: Request) => json(OK_EMPTY));
    await callUpstream({ PORTAL: { fetch: binding }, PORTAL_KEY: "k-test" }, "/api/agent/firme", { cui: "9999999994" }, { ip: "2001:db8::1" });
    expect(global).not.toHaveBeenCalled();
    const req = binding.mock.calls[0]![0];
    expect(req.url).toBe("https://cont.vreauestimare.ro/api/agent/firme?cui=9999999994");
    expect(req.headers.get("X-Agent-Proxy-Key")).toBe("k-test");
    expect(req.headers.get("X-Agent-Client-IP")).toBe("2001:db8::1");
    expect(req.headers.get("X-Agent-Client")).toBeNull();
  });

  it("falls back to the public fetch when only one of binding and key is set", async () => {
    const f = vi.fn(async () => json(OK_EMPTY));
    vi.stubGlobal("fetch", f);
    const binding = vi.fn();
    await callUpstream({ PORTAL: { fetch: binding } }, "/api/agent/firme", { cui: "9999999994" }, {});
    await callUpstream({ PORTAL_KEY: "k" }, "/api/agent/firme", { cui: "9999999994" }, {});
    expect(binding).not.toHaveBeenCalled();
    expect(f).toHaveBeenCalledTimes(2);
    expect(lastRequest(f).headers.get("X-Agent-Proxy-Key")).toBeNull();
  });
});

describe("cleanClientName", () => {
  it("keeps only [A-Za-z0-9 ._-] and at most 40 characters", () => {
    expect(cleanClientName("claude-ai")).toBe("claude-ai");
    expect(cleanClientName("Evil\r\nX-Injected: 1")).toBe("EvilX-Injected 1");
    expect(cleanClientName("ăîșț<script>")).toBe("script");
    expect(cleanClientName("a".repeat(60))).toHaveLength(40);
    expect(cleanClientName("@@@")).toBeUndefined();
    expect(cleanClientName(42)).toBeUndefined();
  });
});

describe("cleanIp", () => {
  it("accepts IPv4 and IPv6 only", () => {
    expect(cleanIp("203.0.113.7")).toBe("203.0.113.7");
    expect(cleanIp("2001:db8::1")).toBe("2001:db8::1");
    expect(cleanIp("1.2.3.4, 5.6.7.8")).toBeUndefined();
    expect(cleanIp("evil")).toBeUndefined();
    expect(cleanIp(null)).toBeUndefined();
  });
});
