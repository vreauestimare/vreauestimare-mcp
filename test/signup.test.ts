import { readFileSync } from "node:fs";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  checkInput, checkOutput, checkSignup, listOptions, listsOutput, mapChecked, mapLists, mapSent, mapSignupError, mapStart, mapState, PATHS,
  sendOutput, sendSignup, signupStatus, startOutput, startSignup, statusOutput,
} from "../src/tools/signup";
import { json, SIGNUP_CHECK_INVALID, SIGNUP_CHECK_OK, SIGNUP_DETAILS, SIGNUP_LISTS, SIGNUP_SENT, SIGNUP_START, SIGNUP_STATE, SIGNUP_TICKET, STATUS_TICKET } from "./fixtures";

afterEach(() => vi.unstubAllGlobals());

const deps = { env: {} };
const caller = { clientName: "Example Client" };
const EMAIL = "ana@exemplu.test";

/** Words a sign-up tool never says: only get_business_page_plans speaks of them. */
const SALES_WORDS = /price|plan|verified|lei\b/i;

/** Stubs the public fetch and returns what was sent. */
function upstream(answer: () => Response) {
  const calls: { url: URL; method: string; body: unknown; type: string | null }[] = [];
  vi.stubGlobal("fetch", vi.fn(async (input: string, init: RequestInit) => {
    calls.push({ url: new URL(input), method: init.method!, body: init.body ? JSON.parse(String(init.body)) : null, type: new Headers(init.headers).get("Content-Type") });
    return answer();
  }));
  return calls;
}

describe("list_signup_options", () => {
  it("maps the towns and the fields of activity, and lists the required and the optional fields", async () => {
    const out = mapLists(SIGNUP_LISTS)!;
    expect(listsOutput.safeParse(out).success).toBe(true);
    expect(out.towns).toEqual([{ slug: "iasi", name: "Iași" }, { slug: "cluj-napoca", name: "Cluj-Napoca" }]);
    expect(out.fields_of_activity.map((f) => f.slug)).toEqual(["instalator", "zugrav"]);
    const required = out.fields.filter((f) => f.required).map((f) => f.name);
    expect(required).toEqual(["company_name", "entity_type", "city_slug", "niche_slug", "address", "phone", "short_description", "email"]);
    expect(out.fields.filter((f) => !f.required).map((f) => f.name)).toEqual(["whatsapp", "website", "long_description"]);
    const calls = upstream(() => json(SIGNUP_LISTS));
    const r = await listOptions(deps, caller);
    expect(r.ok && r.data).toEqual(out);
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.url.search, calls[0]!.body]).toEqual(["GET", PATHS.lists, "", null]);
  });

  it("refuses an answer of another shape, and maps a switched-off sign-up and a rate limit", async () => {
    expect(mapLists({ ok: true, orase: [{ slug: "Not A Slug", nume: "X" }], domenii: [] })).toBeNull();
    expect(mapLists({ ok: true })).toBeNull();
    upstream(() => json({ ok: true }));
    const odd = await listOptions(deps, caller);
    expect(!odd.ok && odd.error.code).toBe("upstream_unexpected");
    upstream(() => json({ ok: false, cod: "oprit", eroare: "x" }, 404));
    const off = await listOptions(deps, caller);
    expect(!off.ok && off.error.code).toBe("signup_switched_off");
    upstream(() => json({ ok: false, cod: "prea_multe_cereri", eroare: "x" }, 429, { "Retry-After": "120" }));
    const limited = await listOptions(deps, caller);
    expect(!limited.ok && limited.error).toMatchObject({ code: "rate_limited", retry_after_seconds: 120 });
  });
});

describe("start_business_signup", () => {
  it("posts the tax id and the declared client name; returns the official name, the fields and the ticket", async () => {
    const calls = upstream(() => json(SIGNUP_START));
    const r = await startSignup({ tax_id: " RO 9999999994 " }, deps, caller);
    expect(r.ok).toBe(true);
    const out = r.ok ? r.data : null;
    expect(startOutput.safeParse(out).success).toBe(true);
    expect(out!.business).toEqual({ tax_id: "9999999994", official_name: "EXEMPLU NOU SRL", town: "Iași" });
    expect([out!.ticket, out!.ticket_expires_at]).toEqual([SIGNUP_TICKET, "2026-12-20T10:00:00.000Z"]);
    expect(out!.fields.length).toBe(11);
    expect(out!.fields_ro["phone"]).toContain("telefonul firmei");
    expect(out!.next_step_ro).toBe(SIGNUP_START.urmatorul_pas);
    expect(out!.next_step).toContain("Do not invent");
    expect(out!.next_step).toContain("go-ahead");
    expect(out!.next_step).toContain("finished by a person at the business, in a browser");
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.type]).toEqual(["POST", PATHS.start, "application/json"]);
    expect(calls[0]!.body).toEqual({ cui: "9999999994", agent: "Example Client" });
    await startSignup({ tax_id: "9999999994" }, deps, {});
    expect(calls[1]!.body).toEqual({ cui: "9999999994" });
  });

  it("accepts a business with no town in the register, and refuses an answer with no ticket", () => {
    expect(mapStart({ ...SIGNUP_START, firma: { ...SIGNUP_START.firma, oras: null } })!.business.town).toBeNull();
    expect(mapStart({ ...SIGNUP_START, bilet: undefined })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, bilet: "x y" })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, ghid: "https://exemplu.com/" })).toBeNull();
  });

  it("refuses a tax id that is not one before anything is sent", async () => {
    const calls = upstream(() => json(SIGNUP_START));
    for (const bad of ["", "abc", "123", "9999999995", "office@exemplu.test", "0700000000"]) {
      const r = await startSignup({ tax_id: bad }, deps, caller);
      expect(!r.ok && r.error.code, bad).toBe("invalid_tax_id");
    }
    expect(calls).toHaveLength(0);
  });
});

describe("check_business_signup", () => {
  it("posts the ticket, the details and the address; the details are the site's `date`", async () => {
    const calls = upstream(() => json(SIGNUP_CHECK_OK));
    const r = await checkSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: ` ${EMAIL} ` }, deps, caller);
    expect(r.ok && r.data).toMatchObject({ valid: true, field_errors: [] });
    expect(checkOutput.safeParse(r.ok && r.data).success).toBe(true);
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.type]).toEqual(["POST", PATHS.check, "application/json"]);
    expect(calls[0]!.body).toEqual({ bilet: SIGNUP_TICKET, date: SIGNUP_DETAILS, email: EMAIL });
    // No address: the key is not sent at all. A key the person left out is not sent either.
    await checkSignup({ ticket: SIGNUP_TICKET, details: { phone: "0700 000 000", website: undefined } }, deps, caller);
    expect(calls[1]!.body).toEqual({ bilet: SIGNUP_TICKET, date: { phone: "0700 000 000" } });
  });

  it("returns the site's errors field by field as a result, not as a tool error", async () => {
    upstream(() => json(SIGNUP_CHECK_INVALID, 422));
    const r = await checkSignup({ ticket: SIGNUP_TICKET, details: {} }, deps, caller);
    expect(r.ok).toBe(true);
    const out = r.ok ? r.data : null;
    expect(out!.valid).toBe(false);
    expect(out!.field_errors).toEqual([
      { field: "phone", message_ro: "Telefonul trebuie să aibă cel puțin 7 cifre." },
      { field: "city_slug", message_ro: "Alege localitatea din listă." },
    ]);
    expect(out!.next_step).toContain("never guess");
    expect(mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: {} })).toBeNull();
    expect(mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: { "Bad Key": "x" } })).toBeNull();
    expect(mapChecked(200, { ok: false })).toBeNull();
  });

  it("sends no email key for a blank address, and says the address was not part of the check", async () => {
    const calls = upstream(() => json(SIGNUP_CHECK_OK));
    const blank = await checkSignup({ ticket: SIGNUP_TICKET, details: {}, email: "  " }, deps, caller);
    expect(calls[0]!.body).toEqual({ bilet: SIGNUP_TICKET, date: {} });
    expect(blank.ok && blank.data.next_step).toContain("no email address was part of this check");
    const withEmail = await checkSignup({ ticket: SIGNUP_TICKET, details: {}, email: EMAIL }, deps, caller);
    expect(withEmail.ok && withEmail.data.next_step).toContain("The details and the email address pass");
    expect(withEmail.ok && withEmail.data.next_step).not.toContain("no email address");
  });

  it("refuses a bad ticket or address before sending, and rejects a field the site does not take", async () => {
    const calls = upstream(() => json(SIGNUP_CHECK_OK));
    const bad = [
      await checkSignup({ ticket: "short", details: {} }, deps, caller),
      await checkSignup({ ticket: SIGNUP_TICKET, details: {}, email: "ana" }, deps, caller),
    ].map((r) => !r.ok && r.error.code);
    expect(bad).toEqual(["invalid_ticket", "invalid_email"]);
    expect(calls).toHaveLength(0);
    expect(checkInput.safeParse({ ticket: SIGNUP_TICKET, details: { terms_accepted: "da" } }).success).toBe(false);
    expect(checkInput.safeParse({ ticket: SIGNUP_TICKET, details: {}, accept_terms: true }).success).toBe(false);
  });

  it("answers a 409 for a phone that already has a page with the claim path", async () => {
    upstream(() => json({ ok: false, cod: "firma_are_pagina", eroare: "x", cauta: "https://cont.vreauestimare.ro/api/agent/firme?cui={cui}" }, 409));
    const r = await checkSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS }, deps, caller);
    expect(!r.ok && r.error.code).toBe("business_has_page");
  });

  it("does not turn an unreadable 200 or an unreadable 422 into a verdict", async () => {
    upstream(() => json({ ok: true, erori: "x" }));
    const a = await checkSignup({ ticket: SIGNUP_TICKET, details: {} }, deps, caller);
    expect(!a.ok && a.error.code).toBe("upstream_unexpected");
    upstream(() => json({ ok: false, cod: "date_invalide", eroare: "x", erori: {} }, 422));
    const b = await checkSignup({ ticket: SIGNUP_TICKET, details: {} }, deps, caller);
    expect(!b.ok && b.error.code).toBe("upstream_unexpected");
  });
});

describe("send_signup_email", () => {
  it("posts the ticket, the details and the address; returns the masked address, the link's time and the status ticket", async () => {
    const calls = upstream(() => json(SIGNUP_SENT));
    const r = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: ` ${EMAIL} ` }, deps, caller);
    const out = r.ok ? r.data : null;
    expect(out).toEqual(mapSent(SIGNUP_SENT));
    expect(sendOutput.safeParse(out).success).toBe(true);
    expect([out!.sent, out!.sent_to, out!.link_valid_for, out!.status_ticket, out!.status_ticket_expires_at]).toEqual([
      true, "o***@exemplu.test", "24 de ore", STATUS_TICKET, "2027-01-18T10:00:00.000Z",
    ]);
    expect(out!.next_step).toContain("No tool can do this step");
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.body]).toEqual(["POST", PATHS.send, { bilet: SIGNUP_TICKET, date: SIGNUP_DETAILS, email: EMAIL }]);
  });

  it("refuses a bad ticket or address before anything is sent: no email can leave", async () => {
    const calls = upstream(() => json(SIGNUP_SENT));
    const codes = [
      await sendSignup({ ticket: "short", details: SIGNUP_DETAILS, email: EMAIL }, deps, caller),
      await sendSignup({ ticket: `${SIGNUP_TICKET} x`, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller),
      await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: "" }, deps, caller),
      await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: "a@b.test, c@d.test" }, deps, caller),
    ].map((r) => !r.ok && r.error.code);
    expect(codes).toEqual(["invalid_ticket", "invalid_ticket", "invalid_email", "invalid_email"]);
    expect(calls).toHaveLength(0);
  });

  it("does not claim the email did not leave when the answer was lost or not understood", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("timeout"); }));
    const lost = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    expect(!lost.ok && lost.error.code).toBe("send_unconfirmed");
    expect(!lost.ok && lost.error.message).toContain("not known whether the email was sent");
    upstream(() => json({ ok: true }));
    const odd = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    expect(!odd.ok && odd.error.code).toBe("send_unconfirmed");
    upstream(() => new Response("<html>bad gateway</html>", { status: 502 }));
    const gateway = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    expect(!gateway.ok && gateway.error.code).toBe("send_unconfirmed");
    upstream(() => json({ ok: false, cod: "baza_indisponibila", eroare: "x" }, 503));
    const db = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    expect(!db.ok && db.error.code).toBe("upstream_unavailable");
    expect(!db.ok && db.error.message).toContain("Nothing was sent");
  });
});

describe("get_signup_status", () => {
  it("reads the state with a GET and the status ticket as a parameter", async () => {
    const calls = upstream(() => json(SIGNUP_STATE));
    const r = await signupStatus({ status_ticket: STATUS_TICKET }, deps, caller);
    expect(r.ok && r.data.state).toBe("waiting_for_confirmation");
    expect(statusOutput.safeParse(r.ok && r.data).success).toBe(true);
    expect([calls[0]!.method, calls[0]!.url.pathname, calls[0]!.url.searchParams.get("bilet"), calls[0]!.body]).toEqual(["GET", PATHS.state, STATUS_TICKET, null]);
  });

  it("puts the ticket in the query as one encoded value, whatever printable characters it has", async () => {
    const calls = upstream(() => json(SIGNUP_STATE));
    const ticket = "aaaaaaaaaa&bilet=zzz#frag/../x%2e?q=1+2aaaaaaa";
    const r = await signupStatus({ status_ticket: ticket }, deps, caller);
    expect(r.ok).toBe(true);
    const url = calls[0]!.url;
    expect(url.pathname).toBe(PATHS.state);
    expect([...url.searchParams.keys()]).toEqual(["bilet"]);
    expect(url.searchParams.get("bilet")).toBe(ticket);
    expect(url.hash).toBe("");
  });

  it("maps all five states and refuses an unknown one", () => {
    const of = (stare: string) => mapState({ ok: true, stare, urmatorul_pas: "x" });
    expect(["netrimisa", "asteapta_confirmarea", "asteapta_aprobarea", "aprobata", "refuzata"].map((s) => of(s)!.state)).toEqual([
      "not_sent", "waiting_for_confirmation", "waiting_for_approval", "approved", "not_approved",
    ]);
    expect(of("alta")).toBeNull();
    expect(of("asteapta_confirmarea")!.next_step).toContain("No tool can do this step");
  });

  it("refuses a bad status ticket before sending, and tells that the start ticket is not the one", async () => {
    const calls = upstream(() => json(SIGNUP_STATE));
    const r = await signupStatus({ status_ticket: "short" }, deps, caller);
    expect(!r.ok && r.error.code).toBe("invalid_status_ticket");
    expect(calls).toHaveLength(0);
    upstream(() => json({ ok: false, cod: "bilet_invalid", eroare: "x" }, 401));
    const old = await signupStatus({ status_ticket: SIGNUP_TICKET }, deps, caller);
    expect(!old.ok && old.error.code).toBe("invalid_status_ticket");
  });
});

/** Every refusal the portal can give: [status, cod, route, the tool error's code, what next_action must mention]. */
const REFUSALS: [number, string, "lists" | "start" | "check" | "send" | "state", string, string][] = [
  [404, "oprit", "start", "signup_switched_off", "inscriere"],
  [403, "cerere_din_alt_site", "start", "request_refused", "guide"],
  [415, "corp_nu_e_json", "start", "upstream_refused", "repository"],
  [400, "corp_invalid", "send", "upstream_refused", "repository"],
  [400, "parametru_necunoscut", "state", "upstream_refused", "repository"],
  [400, "camp_necunoscut", "check", "unknown_field", "list_signup_options"],
  [400, "lipseste_campul", "check", "missing_field", "list_signup_options"],
  [400, "camp_invalid", "send", "invalid_field", "shorten"],
  [413, "corp_prea_mare", "send", "body_too_large", "long_description"],
  [422, "cui_invalid", "start", "invalid_tax_id", "tax id"],
  [422, "cui_negasit", "start", "tax_id_not_found", "digits"],
  [503, "registru_indisponibil", "start", "register_unavailable", "Try again in a few minutes"],
  [422, "firma_inactiva", "start", "business_inactive", "tax id"],
  [409, "firma_are_pagina", "start", "business_has_page", "find_business_page"],
  [409, "inscriere_confirmata", "start", "signup_already_confirmed", "get_signup_status"],
  [403, "nu_se_poate_inscrie", "start", "cannot_sign_up_online", "contact@vreauestimare.ro"],
  [401, "bilet_invalid", "check", "invalid_ticket", "start_business_signup"],
  [401, "bilet_invalid", "state", "invalid_status_ticket", "send_signup_email"],
  [422, "email_invalid", "send", "invalid_email", "Never guess"],
  [422, "date_invalide", "send", "invalid_details", "check_business_signup"],
  [429, "inscriere_deja_trimisa", "send", "signup_already_sent", "get_signup_status"],
  [429, "trimis_deja_azi", "send", "address_already_mailed_today", "tomorrow"],
  [429, "prea_multe_cereri", "send", "rate_limited", "Wait"],
  [503, "email_netrimis", "send", "email_not_sent", "Try again"],
  [503, "baza_indisponibila", "check", "upstream_unavailable", "Try again"],
];

describe("every refusal of the sign-up routes", () => {
  it("gets a code and a next action that says what to do", () => {
    for (const [status, cod, route, code, mention] of REFUSALS) {
      const e = mapSignupError(status, { ok: false, cod, eroare: "x" }, null, route);
      expect(e.code, `${cod} on ${route}`).toBe(code);
      expect(e.message.length, cod).toBeGreaterThan(20);
      expect(e.next_action, `${cod} on ${route}`).toContain(mention);
    }
  });

  it("points a business that has a page to the claim tools, with a way out when the tax id search finds nothing", () => {
    const e = mapSignupError(409, { ok: false, cod: "firma_are_pagina", eroare: "x", cauta: "https://cont.vreauestimare.ro/api/agent/firme?cui=1", revendicare: "https://cont.vreauestimare.ro/api/agent/revendicare" }, null, "start");
    expect(e.next_action).toContain("find_business_page");
    expect(e.next_action).toContain("start_business_page_claim");
    expect(e.next_action).toContain("claim_url");
    expect(e.next_action).toContain("search by name and town");
    expect(e.next_action).toContain("contact@vreauestimare.ro");
    expect(e.next_action).toContain("Do not retry the sign-up");
  });

  it("sends an invalid-details refusal back to a check that carries the email address too", () => {
    const e = mapSignupError(422, { ok: false, cod: "date_invalide", eroare: "x" }, null, "send");
    expect(e.next_action).toContain("same ticket, the same details and the email address");
  });

  it("keeps the retry time: the register's Retry-After, an hour-long wait, and a default of 60 seconds", () => {
    const of = (status: number, cod: string, retry: string | null) => mapSignupError(status, { ok: false, cod, eroare: "x" }, retry, "send");
    expect(of(503, "registru_indisponibil", "300").retry_after_seconds).toBe(300);
    expect(of(429, "trimis_deja_azi", "3600").retry_after_seconds).toBe(3600);
    expect(of(429, "prea_multe_cereri", "999999").retry_after_seconds).toBe(86_400);
    expect(of(429, "prea_multe_cereri", null).retry_after_seconds).toBe(60);
    expect(of(429, "ceva_nou", "30")).toMatchObject({ code: "rate_limited", retry_after_seconds: 30 });
  });

  it("falls back on the status when the code is unknown or there is no body", () => {
    expect(mapSignupError(502, undefined, null, "start").code).toBe("upstream_unavailable");
    expect(mapSignupError(502, undefined, null, "send").code).toBe("send_unconfirmed");
    expect(mapSignupError(404, "<html>", null, "start").code).toBe("upstream_refused");
    expect(mapSignupError(418, { ok: false, cod: "ceva_nou", eroare: "x" }, null, "start").message).toContain("HTTP 418");
  });

  it("through the tools: the refusal reaches the caller as a tool error", async () => {
    upstream(() => json({ ok: false, cod: "firma_inactiva", eroare: "x" }, 422));
    const r = await startSignup({ tax_id: "9999999994" }, deps, caller);
    expect(!r.ok && r.error.code).toBe("business_inactive");
    upstream(() => json({ ok: false, cod: "trimis_deja_azi", eroare: "x" }, 429, { "Retry-After": "7200" }));
    const s = await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    expect(!s.ok && s.error).toMatchObject({ code: "address_already_mailed_today", retry_after_seconds: 7200 });
  });
});

/** Every string in a value, however deep. */
function strings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(strings);
  if (value && typeof value === "object") return Object.values(value).flatMap(strings);
  return [];
}

describe("text from the site is cleaned before it reaches the model", () => {
  const HOSTILE = "A\nB\t\u0000C\r\nD";
  const CLEAN = "A B C D";
  const noControl = (out: unknown) => {
    for (const s of strings(out)) expect(s).not.toMatch(/\p{Cc}/u);
  };

  it("start: the register's name and town, a field rule and the next step lose their control characters", () => {
    const out = mapStart({
      ...SIGNUP_START,
      firma: { cui: "9999999994", nume_oficial: HOSTILE, oras: HOSTILE },
      campuri: { phone: HOSTILE },
      urmatorul_pas: HOSTILE,
    })!;
    noControl(out);
    expect([out.business.official_name, out.business.town, out.fields_ro["phone"], out.next_step_ro]).toEqual([CLEAN, CLEAN, CLEAN, CLEAN]);
  });

  it("start: a value over its length cap makes the whole answer unusable", () => {
    const firma = SIGNUP_START.firma;
    expect(mapStart({ ...SIGNUP_START, firma: { ...firma, nume_oficial: "x".repeat(300) } })).not.toBeNull();
    expect(mapStart({ ...SIGNUP_START, firma: { ...firma, nume_oficial: "x".repeat(301) } })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, firma: { ...firma, oras: "x".repeat(301) } })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, campuri: { phone: "x".repeat(400) } })).not.toBeNull();
    expect(mapStart({ ...SIGNUP_START, campuri: { phone: "x".repeat(401) } })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, urmatorul_pas: "x".repeat(1000) })).not.toBeNull();
    expect(mapStart({ ...SIGNUP_START, urmatorul_pas: "x".repeat(1001) })).toBeNull();
  });

  it("start: a field name that is not a plain name makes the answer unusable", () => {
    expect(mapStart({ ...SIGNUP_START, campuri: { "bad key\n": "x" } })).toBeNull();
    expect(mapStart({ ...SIGNUP_START, campuri: { ["x".repeat(41)]: "x" } })).toBeNull();
  });

  it("sent: the masked address, the link time and the next step lose their control characters; over-long ones are refused", () => {
    const out = mapSent({ ...SIGNUP_SENT, catre: HOSTILE, tine: HOSTILE, urmatorul_pas: HOSTILE })!;
    noControl(out);
    expect([out.sent_to, out.link_valid_for, out.next_step_ro]).toEqual([CLEAN, CLEAN, CLEAN]);
    expect(mapSent({ ...SIGNUP_SENT, catre: "x".repeat(255) })).toBeNull();
    expect(mapSent({ ...SIGNUP_SENT, tine: "x".repeat(61) })).toBeNull();
    expect(mapSent({ ...SIGNUP_SENT, urmatorul_pas: "x".repeat(1001) })).toBeNull();
  });

  it("state: the next step loses its control characters; an over-long one is refused", () => {
    const out = mapState({ ok: true, stare: "aprobata", urmatorul_pas: HOSTILE })!;
    noControl(out);
    expect(out.next_step_ro).toBe(CLEAN);
    expect(mapState({ ok: true, stare: "aprobata", urmatorul_pas: "x".repeat(1001) })).toBeNull();
  });

  it("check: the site's message loses its control characters; an over-long one, or a field name with a newline, is refused", () => {
    const out = mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: { phone: HOSTILE } })!;
    noControl(out);
    expect(out.field_errors).toEqual([{ field: "phone", message_ro: CLEAN }]);
    expect(mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: { phone: "x".repeat(300) } })).not.toBeNull();
    expect(mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: { phone: "x".repeat(301) } })).toBeNull();
    expect(mapChecked(422, { ...SIGNUP_CHECK_INVALID, erori: { "phone\n": "x" } })).toBeNull();
  });

  it("lists: a name loses its control characters; an over-long one is refused", () => {
    const out = mapLists({ ...SIGNUP_LISTS, orase: [{ slug: "iasi", nume: HOSTILE }], domenii: [{ slug: "zugrav", nume: HOSTILE }] })!;
    noControl(out);
    expect([out.towns[0]!.name, out.fields_of_activity[0]!.name]).toEqual([CLEAN, CLEAN]);
    expect(mapLists({ ...SIGNUP_LISTS, orase: [{ slug: "iasi", nume: "x".repeat(121) }] })).toBeNull();
  });
});

describe("the registry manifest", () => {
  it("keeps the description within the registry's 100 characters", () => {
    const manifest = JSON.parse(readFileSync("server.json", "utf8")) as { description: string };
    expect(manifest.description.length).toBeLessThanOrEqual(100);
  });
});

describe("tickets and sales words", () => {
  it("never puts a ticket, the site's own error text or the address in an error", async () => {
    // A hostile or careless upstream error text that carries the tickets is not passed on.
    for (const [status, cod, route] of REFUSALS.map(([s, c, r]) => [s, c, r] as const)) {
      const e = mapSignupError(status, { ok: false, cod, eroare: `${SIGNUP_TICKET} ${STATUS_TICKET} ${EMAIL}` }, null, route);
      const text = JSON.stringify(e);
      for (const secret of [SIGNUP_TICKET, STATUS_TICKET, EMAIL, "eyJ"]) expect(text, `${cod}: ${secret}`).not.toContain(secret);
    }
    // Errors raised before anything is sent, with tickets and an address in the input; then a network failure and an
    // answer of another shape, with tickets in the input.
    const errors: unknown[] = [];
    const keep = (r: { ok: boolean }) => errors.push("error" in r ? r.error : "no error");
    keep(await sendSignup({ ticket: `${SIGNUP_TICKET} bad`, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller));
    keep(await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: `${EMAIL}, x@y.test` }, deps, caller));
    keep(await checkSignup({ ticket: `${SIGNUP_TICKET} bad`, details: {} }, deps, caller));
    keep(await signupStatus({ status_ticket: `${STATUS_TICKET} bad` }, deps, caller));
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error(`failed for ${SIGNUP_TICKET}`); }));
    keep(await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller));
    keep(await signupStatus({ status_ticket: STATUS_TICKET }, deps, caller));
    upstream(() => json({ ok: true, whatever: `${SIGNUP_TICKET}` }));
    keep(await startSignup({ tax_id: "9999999994" }, deps, caller));
    expect(errors).toHaveLength(7);
    for (const error of errors) {
      expect(error).not.toBe("no error");
      const text = JSON.stringify(error);
      for (const secret of [SIGNUP_TICKET, STATUS_TICKET, EMAIL, "x@y.test"]) expect(text).not.toContain(secret);
    }
  });

  it("never logs the request: nothing is written to the console on a send, a refusal or a network failure", async () => {
    const spies = (["log", "info", "warn", "error", "debug"] as const).map((m) => vi.spyOn(console, m).mockImplementation(() => {}));
    upstream(() => json(SIGNUP_SENT));
    await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    upstream(() => json({ ok: false, cod: "date_invalide", eroare: "x" }, 422));
    await sendSignup({ ticket: SIGNUP_TICKET, details: SIGNUP_DETAILS, email: EMAIL }, deps, caller);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("down"); }));
    await signupStatus({ status_ticket: STATUS_TICKET }, deps, caller);
    for (const s of spies) expect(s).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it("never speaks of a price, a plan or Verified in a result or an error of the sign-up tools", async () => {
    const all: string[] = [];
    all.push(JSON.stringify(mapLists(SIGNUP_LISTS)), JSON.stringify(mapStart(SIGNUP_START)), JSON.stringify(mapSent(SIGNUP_SENT)));
    all.push(JSON.stringify(mapChecked(200, SIGNUP_CHECK_OK)), JSON.stringify(mapChecked(422, SIGNUP_CHECK_INVALID)));
    for (const s of ["netrimisa", "asteapta_confirmarea", "asteapta_aprobarea", "aprobata", "refuzata"]) all.push(JSON.stringify(mapState({ ok: true, stare: s, urmatorul_pas: "x" })));
    for (const [status, cod, route] of REFUSALS) all.push(JSON.stringify(mapSignupError(status, { ok: false, cod, eroare: "x" }, "60", route)));
    all.push(JSON.stringify(mapSignupError(500, undefined, null, "send")), JSON.stringify(mapSignupError(418, undefined, null, "start")));
    expect(all.length).toBeGreaterThan(30);
    for (const text of all) expect(text).not.toMatch(SALES_WORDS);
  });
});
