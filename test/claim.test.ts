import { afterEach, describe, expect, it, vi } from "vitest";
import {
  claimStatus, cleanEmail, cleanPageUrl, mapClaimError, mapSent, mapStart, mapStatus, mapVerify, PATHS, safeSnippet, sendClaimEmail,
  sendOutput, startClaim, startOutput, statusOutput, verifyBadge, verifyOutput,
} from "../src/tools/claim";
import { TOOLS } from "../src/tools";
import { BADGE_FOUND, BADGE_MISSING, json, PROOF, SENT, SNIPPET, START_OPEN, START_TAKEN, TICKET } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const deps = { env: {} };
const caller = { clientName: "Example Client" };

/** Stubs the public fetch and returns what was sent. */
function upstream(answer: () => Response) {
  const calls: { url: URL; method: string; body: unknown; type: string | null }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
    calls.push({ url: new URL(input), method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null, type: new Headers(init.headers).get("Content-Type") });
    return answer();
  }));
  return calls;
}

describe("start_business_page_claim", () => {
  it("maps an open page: the ticket, each way in English, the snippet as written, the person's link", () => {
    const out = mapStart(START_OPEN)!;
    expect(startOutput.safeParse(out).success).toBe(true);
    expect(out.business).toEqual({ name: "Exemplu SRL", trade_and_town: "Instalator, Iași", page_url: "https://vreauestimare.ro/firma/exemplu-srl-iasi/" });
    expect([out.state, out.ticket, out.ticket_expires_at]).toEqual(["claimable", TICKET, "2026-12-26T10:00:00.000Z"]);
    expect(out.ways.map((w) => [w.way, w.done_by])).toEqual([
      ["business_email", "assistant"], ["domain_email", "assistant"], ["website_badge", "assistant"], ["whatsapp", "person"], ["business_document", "person"],
    ]);
    expect(out.ways[2]!.html_snippet).toBe(SNIPPET);
    expect(out.ways[3]!.link).toBe("https://cont.vreauestimare.ro/revendica/123?src=asistent");
    expect(out.ways.every((w) => w.how.length > 20)).toBe(true);
    expect(out.next_step).toContain("read the Terms");
    expect(out.next_step_ro).toBe(START_OPEN.urmatorul_pas);
  });

  it("maps a page that is not open: no ticket, no ways", () => {
    const out = mapStart(START_TAKEN)!;
    expect([out.state, out.ticket, out.ways.length]).toEqual(["has_account", null, 0]);
    expect(out.next_step).toContain("/login");
  });

  it("refuses an unexpected answer: an open page with no ticket, a ticket on a closed page, a snippet or a link that points elsewhere", () => {
    expect(mapStart({ ok: true })).toBeNull();
    expect(mapStart({ ...START_OPEN, bilet: undefined })).toBeNull();
    expect(mapStart({ ...START_TAKEN, bilet: TICKET })).toBeNull();
    const withWay = (way: Record<string, unknown>) => ({ ...START_OPEN, cai: [way] });
    expect(mapStart(withWay({ fel: "insigna", cod_html: '<a href="https://exemplu.com/x">x</a>' }))).toBeNull();
    expect(mapStart(withWay({ fel: "insigna" }))).toBeNull();
    expect(mapStart(withWay({ fel: "whatsapp", doar_omul: true, link: "https://exemplu.com/x" }))).toBeNull();
    expect(mapStart(withWay({ fel: "whatsapp", doar_omul: true }))).toBeNull();
    // A way this version does not know is left out, the rest stays.
    expect(mapStart({ ...START_OPEN, cai: [{ fel: "ceva_nou" }, START_OPEN.cai[0]] })!.ways.map((w) => w.way)).toEqual(["business_email"]);
  });

  it("posts the claim link and the declared client name; refuses anything that is not a claim link before sending", async () => {
    const calls = upstream(() => json(START_OPEN));
    const r = await startClaim({ claim_url: " https://cont.vreauestimare.ro/revendica/123?src=asistent " }, deps, caller);
    expect(r.ok).toBe(true);
    expect(calls).toHaveLength(1);
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.type]).toEqual(["POST", PATHS.start, "application/json"]);
    expect(calls[0]!.body).toEqual({ firma: "https://cont.vreauestimare.ro/revendica/123?src=asistent", agent: "Example Client" });
    for (const bad of ["", "  ", "https://exemplu.com/revendica/123", "office@exemplu.test", "two words"]) {
      const refused = await startClaim({ claim_url: bad }, deps, caller);
      expect(!refused.ok && refused.error.code, bad).toBe("invalid_claim_url");
    }
    expect(calls).toHaveLength(1);
    // The last part of the link alone is accepted too; without a declared name no agent field is sent.
    await startClaim({ claim_url: "123" }, deps, {});
    expect(calls[1]!.body).toEqual({ firma: "123" });
  });
});

describe("send_claim_email", () => {
  it("sends the ticket and the address to the email route, or with a proof to the badge email route", async () => {
    const calls = upstream(() => json(SENT));
    const plain = await sendClaimEmail({ ticket: TICKET, email: " office@exemplu.test " }, deps, caller);
    expect(plain.ok && plain.data).toEqual(mapSent(SENT));
    expect(sendOutput.safeParse(mapSent(SENT)).success).toBe(true);
    expect([calls[0]!.url.pathname, calls[0]!.body]).toEqual([PATHS.email, { bilet: TICKET, email: "office@exemplu.test" }]);
    await sendClaimEmail({ ticket: TICKET, email: "ana@exemplu.test", badge_proof: PROOF }, deps, caller);
    expect([calls[1]!.url.pathname, calls[1]!.body]).toEqual([PATHS.badgeEmail, { bilet: TICKET, dovada: PROOF, email: "ana@exemplu.test" }]);
    expect(mapSent(SENT)!.next_step).toContain("No tool can do this step");
  });

  it("refuses a bad ticket, address or proof before anything is sent", async () => {
    const calls = upstream(() => json(SENT));
    const codes = [
      await sendClaimEmail({ ticket: "short", email: "office@exemplu.test" }, deps, caller),
      await sendClaimEmail({ ticket: `${TICKET} x`, email: "office@exemplu.test" }, deps, caller),
      await sendClaimEmail({ ticket: TICKET, email: "office" }, deps, caller),
      await sendClaimEmail({ ticket: TICKET, email: "a@b.test, c@d.test" }, deps, caller),
      await sendClaimEmail({ ticket: TICKET, email: "office@exemplu.test", badge_proof: "x y" }, deps, caller),
    ].map((r) => !r.ok && r.error.code);
    expect(codes).toEqual(["invalid_ticket", "invalid_ticket", "invalid_email", "invalid_email", "invalid_badge_proof"]);
    expect(calls).toHaveLength(0);
  });

  it("says plainly when nothing was sent", async () => {
    upstream(() => json({ ok: false, cod: "adresa_nu_se_potriveste", eroare: "x" }, 422));
    const r = await sendClaimEmail({ ticket: TICKET, email: "altcineva@exemplu.test" }, deps, caller);
    expect(!r.ok && [r.error.code, r.error.message.includes("nothing was sent")]).toEqual(["email_does_not_match", true]);
  });
});

describe("verify_website_badge", () => {
  it("maps a found badge to a proof and a missing one to a reason", async () => {
    const found = mapVerify(BADGE_FOUND)!;
    expect(verifyOutput.safeParse(found).success).toBe(true);
    expect([found.found, found.found_on, found.badge_proof, found.reason]).toEqual([true, "https://exemplu.test/contact", PROOF, null]);
    const missing = mapVerify(BADGE_MISSING)!;
    expect([missing.found, missing.badge_proof, missing.reason]).toEqual([false, null, "not_found"]);
    expect(mapVerify({ ...BADGE_MISSING, motiv: "nesigur" })!.reason).toBe("could_not_read");
    expect(mapVerify({ ...BADGE_FOUND, dovada: undefined })).toBeNull();
    expect(mapVerify({ ...BADGE_FOUND, pagina_gasita: "javascript:alert(1)" })).toBeNull();
  });

  it("posts the ticket and the page; refuses an address that is not http(s) before sending", async () => {
    const calls = upstream(() => json(BADGE_FOUND));
    expect((await verifyBadge({ ticket: TICKET, page_url: "https://exemplu.test/contact" }, deps, caller)).ok).toBe(true);
    expect([calls[0]!.url.pathname, calls[0]!.body]).toEqual([PATHS.badge, { bilet: TICKET, pagina: "https://exemplu.test/contact" }]);
    for (const bad of ["exemplu.test/contact", "ftp://exemplu.test/x", "https://user:pw@exemplu.test/", `https://exemplu.test/${"a".repeat(300)}`]) {
      const r = await verifyBadge({ ticket: TICKET, page_url: bad }, deps, caller);
      expect(!r.ok && r.error.code, bad).toBe("invalid_page_url");
    }
    expect(calls).toHaveLength(1);
  });
});

describe("get_claim_status", () => {
  it("reads the state with a GET and the ticket as a parameter", async () => {
    const calls = upstream(() => json({ ok: true, stare: "are_cont" }));
    const r = await claimStatus({ ticket: TICKET }, deps, caller);
    expect(r.ok && r.data.state).toBe("has_account");
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.url.searchParams.get("bilet"), calls[0]!.body]).toEqual(["GET", PATHS.state, TICKET, null]);
    expect(statusOutput.safeParse(mapStatus({ ok: true, stare: "libera" })).success).toBe(true);
    expect(mapStatus({ ok: true, stare: "libera" })!.next_step).toContain("nobody has finished the claim yet");
    expect(mapStatus({ ok: true, stare: "alta" })).toBeNull();
  });
});

describe("errors of the claim routes", () => {
  it("gives every refusal a code and a next action", () => {
    const of = (status: number, cod: string, more: Record<string, unknown> = {}, retry: string | null = null) =>
      mapClaimError(status, { ok: false, cod, eroare: "x", ...more }, retry);
    expect(of(401, "bilet_invalid").code).toBe("invalid_ticket");
    expect(of(401, "dovada_invalida").code).toBe("invalid_badge_proof");
    expect(of(404, "pagina_negasita").code).toBe("page_not_found");
    expect(of(404, "oprit").code).toBe("claim_switched_off");
    expect(of(409, "fel_indisponibil").code).toBe("way_not_available");
    expect(of(409, "site_schimbat").code).toBe("website_changed");
    expect(of(422, "pagina_nu_e_pe_site").code).toBe("page_not_on_business_website");
    expect(of(503, "email_netrimis").code).toBe("email_not_sent");
    expect(of(503, "baza_indisponibila").code).toBe("upstream_unavailable");
    expect(of(403, "cerere_din_alt_site").code).toBe("upstream_refused");
    const closed = of(409, "pagina_nu_se_poate_revendica", { stare: "are_cont" });
    expect([closed.code, closed.message.includes("has_account"), closed.next_action.includes("/login")]).toEqual(["not_claimable_now", true, true]);
    expect(of(429, "trimis_deja_azi", {}, "3600")).toMatchObject({ code: "already_sent_today", retry_after_seconds: 3600 });
    expect(of(429, "prea_multe_adrese", {}, "999999")).toMatchObject({ code: "too_many_addresses_today", retry_after_seconds: 86_400 });
    expect(of(429, "prea_multe_cereri")).toMatchObject({ code: "rate_limited", retry_after_seconds: 60 });
    expect(mapClaimError(502, undefined, null).code).toBe("upstream_unavailable");
  });

  it("answers a network failure and an answer of another shape without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    const down = await claimStatus({ ticket: TICKET }, deps, caller);
    expect(!down.ok && down.error.code).toBe("upstream_unavailable");
    vi.stubGlobal("fetch", vi.fn(async () => json({ ok: true })));
    const odd = await claimStatus({ ticket: TICKET }, deps, caller);
    expect(!odd.ok && odd.error.code).toBe("upstream_unexpected");
  });
});

describe("input and snippet checks", () => {
  it("cleanEmail and cleanPageUrl", () => {
    expect(cleanEmail(" office@exemplu.test ")).toBe("office@exemplu.test");
    for (const bad of ["", "office", "office@exemplu", "a b@exemplu.test", "a@b@exemplu.test", "<a@exemplu.test>", `${"a".repeat(250)}@exemplu.test`]) expect(cleanEmail(bad), bad).toBeNull();
    expect(cleanPageUrl("http://exemplu.test/")).toBe("http://exemplu.test/");
  });

  it("safeSnippet passes only links and images on vreauestimare.ro, with no script", () => {
    expect(safeSnippet(SNIPPET)).toBe(SNIPPET);
    expect(safeSnippet('<a href="https://vreauestimare.ro/firma/a/?x=1&amp;c=VE-AB12CD">Listat pe VreauEstimare.ro</a>')).not.toBeNull();
    for (const bad of [
      "text only",
      '<a href="https://exemplu.com/">x</a>',
      '<a href="https://vreauestimare.ro/a/"><img src="https://exemplu.com/p.png"></a>',
      '<a href="https://vreauestimare.ro/a/" onclick="x()">x</a>',
      '<a href="https://vreauestimare.ro/a/">x</a><script>x</script>',
      '<a href="javascript:alert(1)">x</a>',
      "<a href=https://exemplu.com/>x</a>",
      `<a href="https://vreauestimare.ro/a/">${"x".repeat(2000)}</a>`,
    ]) expect(safeSnippet(bad), bad).toBeNull();
  });
});

describe("the tool list", () => {
  it("says prices and plans only in the plans tool, Terms acceptance nowhere, and marks only the two email tools as writing", () => {
    expect(TOOLS.filter((t) => !t.readOnly).map((t) => t.name)).toEqual(["send_claim_email", "send_signup_email"]);
    for (const t of TOOLS) {
      expect(`${t.title} ${t.summary}`, t.name).not.toMatch(/accepts? the terms/i);
      if (t.name !== "get_business_page_plans") expect(`${t.title} ${t.summary}`, t.name).not.toMatch(/price|plan|verified|lei\b/i);
    }
  });
});

describe("get_business_page_plans", () => {
  const PLANS = {
    ok: true,
    planuri: [
      { cod: "gratuit", nume: "Gratuit", gratuit: true, pret_lunar: null, include: ["Pagina firmei pe site"] },
      { cod: "verified", nume: "Verified", gratuit: false, pret_lunar: { suma: 195, moneda: "lei", perioada: "lună" }, include_in_plus: ["Deasupra tuturor firmelor gratuite"] },
    ],
    cum_se_alege: "Omul de la firmă alege planul din contul firmei.",
    termeni: "https://vreauestimare.ro/termeni-si-conditii/#abonamente-specialisti",
  };

  it("passes on the site's rows and price, and says where the exact price is when there is none", async () => {
    const { getPlans, mapPlans, outputSchema: plansOutput } = await import("../src/tools/plans");
    const out = mapPlans(PLANS)!;
    expect(plansOutput.safeParse(out).success).toBe(true);
    expect(out.plans).toEqual([
      { code: "free", name: "Gratuit", free: true, monthly_price: null, price_note_ro: null, vat_note_ro: null, includes_ro: ["Pagina firmei pe site"] },
      { code: "verified", name: "Verified", free: false, monthly_price: { amount: 195, currency: "RON" }, price_note_ro: null, vat_note_ro: null, includes_ro: ["Deasupra tuturor firmelor gratuite"] },
    ]);
    const noPrice = mapPlans({ ...PLANS, planuri: [{ ...PLANS.planuri[1], pret_lunar: null, pret_nota: "Prețul exact se vede la plată." }] })!;
    expect([noPrice.plans[0]!.monthly_price, noPrice.plans[0]!.price_note_ro]).toEqual([null, "Prețul exact se vede la plată."]);
    expect(mapPlans({ ...PLANS, termeni: "https://exemplu.com/" })).toBeNull();
    // The VAT phrase on the paid plan's row is passed on as the site words it; without it the field is null and the answer still maps.
    const withVat = mapPlans({ ...PLANS, planuri: [PLANS.planuri[0], { ...PLANS.planuri[1], tva: "preț final, nu se adaugă TVA" }] })!;
    expect(plansOutput.safeParse(withVat).success).toBe(true);
    expect(withVat.plans.map((p) => p.vat_note_ro)).toEqual([null, "preț final, nu se adaugă TVA"]);
    expect(mapPlans({ ...PLANS, planuri: [{ ...PLANS.planuri[1], tva: "x".repeat(300) }] })).toBeNull();
    const calls = upstream(() => json(PLANS));
    expect((await getPlans(deps, caller)).ok).toBe(true);
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.url.search]).toEqual(["GET", "/api/agent/planuri", ""]);
    upstream(() => json({ ok: false, cod: "oprit", eroare: "x" }, 404));
    const off = await getPlans(deps, caller);
    expect(!off.ok && off.error.code).toBe("plans_switched_off");
  });
});
