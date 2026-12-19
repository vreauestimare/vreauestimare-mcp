import { afterEach, describe, expect, it, vi } from "vitest";
import { findBusinessPage, mapError, mapSuccess, MAX_UPSTREAM_BYTES, nextStepEn, outputSchema, siteLink } from "../src/tools/find_business_page";
import { json, OK_BY_NAME_MIXED, OK_BY_TAX_ID, OK_EMPTY } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

describe("mapSuccess", () => {
  it("maps every field to English names and keeps the Romanian next step", () => {
    const out = mapSuccess(OK_BY_TAX_ID)!;
    expect(out).toEqual({
      searched: { by: "tax_id", tax_id: "9999999994" },
      results: [
        {
          name: "Exemplu SRL",
          trade_and_town: "Instalator, Iași",
          state: "claimable",
          page_url: "https://vreauestimare.ro/firma/exemplu-srl-iasi/",
          claim_url: "https://cont.vreauestimare.ro/revendica/123?src=asistent",
        },
      ],
      next_step: nextStepEn(out.results, "tax_id"),
      next_step_ro: OK_BY_TAX_ID.urmatorul_pas,
      guide_url: "https://vreauestimare.ro/ghiduri/inscriere-firma/",
    });
    expect(outputSchema.safeParse(out).success).toBe(true);
  });

  it("maps all four states and keeps the upstream order", () => {
    const out = mapSuccess(OK_BY_NAME_MIXED)!;
    expect(out.searched).toEqual({ by: "name", name: "Exemplu", town: "Iași" });
    expect(out.results.map((r) => [r.name, r.state])).toEqual([
      ["Exemplu Doi SRL", "has_account"],
      ["Exemplu Unu SRL", "inactive_in_register"],
      ["Exemplu Trei SRL", "not_claimable_online"],
    ]);
    expect(out.next_step).toContain("already has an account");
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...OK_BY_TAX_ID.rezultate[0], stare: "are_cont", revendica: null }] })!.results[0]!.state).toBe("has_account");
  });

  it("refuses an unexpected shape, an unknown state or a link outside vreauestimare.ro", () => {
    expect(mapSuccess({ ok: true })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...OK_BY_TAX_ID.rezultate[0], stare: "noua" }] })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...OK_BY_TAX_ID.rezultate[0], revendica: "https://exemplu.com/x" }] })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...OK_BY_TAX_ID.rezultate[0], pagina: "http://vreauestimare.ro/x" }] })).toBeNull();
  });
});

describe("nextStepEn", () => {
  it("covers every case", () => {
    expect(nextStepEn([], "tax_id")).toContain("Check the digits");
    expect(nextStepEn([], "name")).toContain("search by tax_id");
    expect(nextStepEn(mapSuccess(OK_BY_TAX_ID)!.results, "tax_id")).toContain("opens claim_url");
    const notOnline = mapSuccess({ ...OK_BY_NAME_MIXED, rezultate: [OK_BY_NAME_MIXED.rezultate[2]] })!.results;
    expect(nextStepEn(notOnline, "name")).toContain("cannot be claimed online");
  });
});

describe("mapError", () => {
  it("turns 429 into a wait with the Retry-After seconds", () => {
    const e = mapError(429, { ok: false, cod: "prea_multe_cereri", eroare: "x" }, "120");
    expect(e).toMatchObject({ code: "rate_limited", retry_after_seconds: 120 });
    expect(e.next_action).toContain("Wait 120 seconds");
    expect(mapError(429, undefined, null).retry_after_seconds).toBe(60);
  });
  it("tells the model what to do for each upstream refusal", () => {
    expect(mapError(422, { ok: false, cod: "oras_necunoscut", eroare: "x" }, null)).toMatchObject({ code: "unknown_town" });
    expect(mapError(422, { ok: false, cod: "oras_necunoscut", eroare: "x" }, null).next_action).toMatch(/spelling.*tax_id/);
    expect(mapError(422, { ok: false, cod: "cui_invalid", eroare: "x" }, null).code).toBe("invalid_tax_id");
    expect(mapError(422, { ok: false, cod: "nume_invalid", eroare: "x" }, null).code).toBe("invalid_name");
    expect(mapError(422, { ok: false, cod: "lipseste_orasul", eroare: "x" }, null).code).toBe("invalid_town");
    expect(mapError(404, { ok: false, cod: "oprit", eroare: "x" }, null).code).toBe("search_switched_off");
    expect(mapError(503, { ok: false, cod: "cautare_indisponibila", eroare: "x" }, null).code).toBe("upstream_unavailable");
    expect(mapError(502, "<html>", null).code).toBe("upstream_unavailable");
    expect(mapError(403, { ok: false, cod: "cerere_din_alt_site", eroare: "x" }, null).code).toBe("upstream_refused");
  });
});

describe("findBusinessPage", () => {
  const deps = { env: {} };

  it("never calls upstream for refused input", async () => {
    const f = vi.fn();
    vi.stubGlobal("fetch", f);
    const r = await findBusinessPage({ name: "0722 123 456", town: "Iași" }, deps, {});
    expect(r).toMatchObject({ ok: false, error: { code: "invalid_name" } });
    expect(f).not.toHaveBeenCalled();
  });

  it("returns the mapped output for a 200", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => json(OK_EMPTY)));
    const r = await findBusinessPage({ tax_id: "9999999994" }, deps, {});
    expect(r.ok && r.data.results).toEqual([]);
  });

  it("passes on only plain HTTPS links of the site, in the parser's own form", () => {
    for (const bad of [
      "https://evil.example@vreauestimare.ro/", "https://user:pass@vreauestimare.ro/", "https://vreauestimare.ro:8443/x",
      "http://vreauestimare.ro/", "https://vreauestimare.ro.evil.example/", "https://evilvreauestimare.ro/", "javascript:alert(1)",
      "//vreauestimare.ro/", "",
    ]) expect(siteLink(bad), bad).toBeNull();
    expect(siteLink("  https://VreauEstimare.ro/firma/a/ ")).toBe("https://vreauestimare.ro/firma/a/");
    expect(siteLink("https://cont.vreauestimare.ro/revendica/1?src=asistent")).toBe("https://cont.vreauestimare.ro/revendica/1?src=asistent");
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...OK_BY_TAX_ID.rezultate[0], pagina: "https://evil.example@vreauestimare.ro/" }] })).toBeNull();
  });

  it("caps what it accepts from the API: result count, text lengths, control characters, body size", async () => {
    const row = OK_BY_TAX_ID.rezultate[0]!;
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: Array.from({ length: 21 }, () => row) })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...row, nume: "x".repeat(301) }] })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, urmatorul_pas: "x".repeat(1001) })).toBeNull();
    expect(mapSuccess({ ...OK_BY_TAX_ID, rezultate: [{ ...row, nume: "Exemplu\n\u0000SRL" }] })!.results[0]!.name).toBe("Exemplu SRL");
    const huge = JSON.stringify({ ...OK_EMPTY, urmatorul_pas: "x".repeat(MAX_UPSTREAM_BYTES) });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(huge, { status: 200, headers: { "Content-Type": "application/json" } })));
    expect(await findBusinessPage({ tax_id: "9999999994" }, deps, {})).toMatchObject({ ok: false, error: { code: "upstream_unexpected" } });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("{}", { status: 200, headers: { "Content-Length": String(MAX_UPSTREAM_BYTES + 1) } })));
    expect(await findBusinessPage({ tax_id: "9999999994" }, deps, {})).toMatchObject({ ok: false, error: { code: "upstream_unexpected" } });
  });

  it("maps a network failure and an unexpected body", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new TypeError("network"); }));
    expect(await findBusinessPage({ tax_id: "9999999994" }, deps, {})).toMatchObject({ ok: false, error: { code: "upstream_unavailable" } });
    vi.stubGlobal("fetch", vi.fn(async () => json({ hello: 1 })));
    expect(await findBusinessPage({ tax_id: "9999999994" }, deps, {})).toMatchObject({ ok: false, error: { code: "upstream_unexpected" } });
  });
});
