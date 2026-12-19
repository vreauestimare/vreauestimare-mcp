/**
 * The claim tools, over the API's claim routes (POST /api/agent/revendicare and below): start a claim for a page that
 * find_business_page found, send the confirmation link to the business's own email address, or check a badge on the
 * business's own website and then send the sign-in link.
 *
 * What is never here: the last step. The person at the business opens the emailed link in a browser, reads the Terms
 * and presses the button. No tool accepts the Terms or opens that link.
 *
 * The ticket and the badge proof are opaque signed values from the API. This server keeps nothing between calls: the
 * assistant passes them back.
 */
import * as z from "zod";
import type { ServerContext } from "@modelcontextprotocol/server";
import { CONTACT_EMAIL, GUIDE_URL, UPSTREAM_BASE } from "../meta";
import { callUpstream, type Caller } from "../upstream";
import { plainText, readJson, siteLink, siteUrl } from "./find_business_page";
import { annotations, callerOf, errorResult, okResult, type ToolDeps, type ToolError, type ToolModule } from "./types";

export const PATHS = {
  start: "/api/agent/revendicare",
  email: "/api/agent/revendicare/email",
  badge: "/api/agent/revendicare/insigna",
  badgeEmail: "/api/agent/revendicare/insigna/email",
  state: "/api/agent/revendicare/stare",
} as const;

export const START = "start_business_page_claim";
export const SEND = "send_claim_email";
export const VERIFY = "verify_website_badge";
export const STATUS = "get_claim_status";

type Result<T> = { ok: true; data: T } | { ok: false; error: ToolError };

// ---------------------------------------------------------------------------------------------------------------------
// States and errors
// ---------------------------------------------------------------------------------------------------------------------

const STATES = ["claimable", "has_account", "not_claimable_online", "inactive_in_register", "not_found"] as const;
type State = (typeof STATES)[number];

const UPSTREAM_STATES = ["libera", "are_cont", "nu_se_preia_online", "inactiva_in_registru", "negasita"] as const;
const STATE_OF: Record<(typeof UPSTREAM_STATES)[number], State> = {
  libera: "claimable",
  are_cont: "has_account",
  nu_se_preia_online: "not_claimable_online",
  inactiva_in_registru: "inactive_in_register",
  negasita: "not_found",
};

const STATE_DESCRIPTION =
  "claimable: the page can be claimed. has_account: the page already has an account. not_claimable_online: the page cannot be " +
  "claimed online. inactive_in_register: the business is inactive or deregistered in the public register. not_found: the page is no longer on the site.";

/** What a person does about a page in this state, in English. */
export function stateNextStep(state: State): string {
  switch (state) {
    case "claimable":
      return `The page can be claimed. Call ${START} with the page's claim_url to see the ways.`;
    case "has_account":
      return `The page already has an account. A person at the business signs in at ${UPSTREAM_BASE}/login with the business's email address.`;
    case "inactive_in_register":
      return "The business is inactive or deregistered in the public register, so the page cannot be claimed online.";
    case "not_found":
      return "The page is no longer on the site. Call find_business_page again.";
    default:
      return `The page cannot be claimed online. A person at the business writes to ${CONTACT_EMAIL} from a business email address, or with a business document attached.`;
  }
}

const UNAVAILABLE: ToolError = {
  code: "upstream_unavailable",
  message: "VreauEstimare.ro is not available right now. Nothing was sent.",
  next_action: "Try again in a few minutes with the same input.",
};

const UNEXPECTED: ToolError = {
  code: "upstream_unexpected",
  message: "VreauEstimare.ro answered in an unexpected format.",
  next_action: `Try again later, or follow the guide at ${GUIDE_URL} in a browser.`,
};

const upstreamError = z.object({ ok: z.literal(false), cod: z.string(), eroare: z.string(), stare: z.enum(UPSTREAM_STATES).optional() });

/** An HTTP error of the claim routes as a tool error with a next action. */
export function mapClaimError(status: number, body: unknown, retryAfterHeader: string | null): ToolError {
  const e = upstreamError.safeParse(body).data;
  const n = Number.parseInt(retryAfterHeader ?? "", 10);
  const seconds = Number.isFinite(n) && n > 0 ? Math.min(n, 86_400) : 60;
  switch (e?.cod) {
    case "bilet_invalid":
      return { code: "invalid_ticket", message: "The ticket is not valid or has expired (a ticket lasts 7 days).", next_action: `Call ${START} again to get a new ticket.` };
    case "dovada_invalida":
      return { code: "invalid_badge_proof", message: "The badge proof is not valid or has expired (a proof lasts one hour).", next_action: `Call ${VERIFY} again, then ${SEND} with the new badge_proof.` };
    case "firma_invalida":
      return { code: "invalid_claim_url", message: "claim_url is not a claim link of a page on VreauEstimare.ro.", next_action: "Call find_business_page and pass the claim_url of the result unchanged." };
    case "pagina_negasita":
      return { code: "page_not_found", message: "The business's page was not found on the site.", next_action: "Call find_business_page again." };
    case "pagina_nu_se_poate_revendica": {
      const state = e.stare ? STATE_OF[e.stare] : undefined;
      return {
        code: "not_claimable_now",
        message: `The page cannot be claimed now${state ? ` (state: ${state})` : ""}. Nothing was sent.`,
        next_action: state ? stateNextStep(state) : `Call ${STATUS} with the ticket to see the page's state.`,
      };
    }
    case "fel_indisponibil":
      return { code: "way_not_available", message: "The business's page does not offer this way of claiming.", next_action: `Call ${START} again and use one of the ways it lists.` };
    case "email_invalid":
      return { code: "invalid_email", message: "The email address is not a whole address of the form name@domain.", next_action: "Ask the person for the address and call the tool again." };
    case "adresa_nu_se_potriveste":
      return {
        code: "email_does_not_match",
        message: "The address is neither the one on the business's page nor an address on the domain of the business's website, so nothing was sent.",
        next_action: "Ask the person for the business's email address exactly as it appears on the business's page, or for an address on the domain of the business's website. Other addresses are never accepted.",
      };
    case "pagina_nu_e_pe_site":
      return { code: "page_not_on_business_website", message: "page_url must be a page of the business's own website, the one shown on its VreauEstimare.ro page.", next_action: "Call the tool again with the address of the page on the business's website where the snippet was put." };
    case "site_schimbat":
      return { code: "website_changed", message: "The website on the business's page changed after the badge was found, so nothing was sent.", next_action: `Call ${START} again.` };
    case "trimis_deja_azi":
      return {
        code: "already_sent_today",
        message: "The link was already sent to this address today.",
        next_action: "The person at the business looks for the email in Inbox or Spam. Otherwise try again tomorrow.",
        retry_after_seconds: seconds,
      };
    case "prea_multe_adrese":
      return { code: "too_many_addresses_today", message: "Links were requested for too many addresses today, so no other link was sent.", next_action: "Try again tomorrow.", retry_after_seconds: seconds };
    case "email_netrimis":
      return { code: "email_not_sent", message: "The email could not be sent right now.", next_action: "Try again in a few minutes with the same input." };
    case "oprit":
      return { code: "claim_switched_off", message: "Claiming through assistants is switched off at the moment.", next_action: `A person at the business follows the guide at ${GUIDE_URL} in a browser.` };
  }
  if (status === 429) {
    return { code: "rate_limited", message: "Too many requests from this address.", next_action: `Wait ${seconds} seconds, then call the tool again with the same input.`, retry_after_seconds: seconds };
  }
  if (status >= 500) return UNAVAILABLE;
  return {
    code: "upstream_refused",
    message: `VreauEstimare.ro refused the request (HTTP ${status}).`,
    next_action: `Check the input against the tool's description and try once more; if it fails again, follow the guide at ${GUIDE_URL}.`,
  };
}

/** One call to a claim route, mapped: `map` turns a 200 body into the tool's output, or null when it has another shape. */
async function step<T>(
  deps: ToolDeps,
  caller: Caller,
  path: string,
  how: { params?: Record<string, string>; body?: Record<string, string> },
  map: (body: unknown) => T | null,
): Promise<Result<T>> {
  let res: Response;
  try {
    res = await callUpstream(deps.env, path, how.params ?? {}, caller, how.body);
  } catch {
    return { ok: false, error: UNAVAILABLE };
  }
  const body = await readJson(res);
  if (res.status !== 200) return { ok: false, error: mapClaimError(res.status, body, res.headers.get("Retry-After")) };
  const data = map(body);
  return data ? { ok: true, data } : { ok: false, error: UNEXPECTED };
}

// ---------------------------------------------------------------------------------------------------------------------
// Inputs, checked before anything is sent
// ---------------------------------------------------------------------------------------------------------------------

/** A ticket or a proof: one run of printable ASCII, as the API signs them. */
export const TOKEN = /^[\x21-\x7E]{20,1024}$/;
const token = (what: string) => z.string().max(1024).describe(what);

const BAD_TICKET: ToolError = {
  code: "invalid_ticket",
  message: `ticket must be the ticket value returned by ${START}, unchanged.`,
  next_action: `Call ${START} to get a ticket.`,
};

/** A whole address, name@domain.tld, at most 254 characters, or null. */
export function cleanEmail(raw: string): string | null {
  const s = raw.trim();
  return s.length <= 254 && /^[^\s@<>"]+@[^\s@<>"]+\.[^\s@<>".]{2,}$/.test(s) ? s : null;
}

/** An http or https address with no user name or password, at most 300 characters, or null. */
export function cleanPageUrl(raw: string): string | null {
  const s = raw.trim();
  if (s.length > 300) return null;
  try {
    const u = new URL(s);
    return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password ? s : null;
  } catch {
    return null;
  }
}

/**
 * The badge snippet as the API wrote it, or null: at most 2000 characters, no script, and every link or image address
 * in it is on vreauestimare.ro. An assistant pastes this into a business's website, so nothing else may ride in it.
 */
export function safeSnippet(html: string): string | null {
  if (html.length > 2000 || /<\s*script|\son\w+\s*=|javascript:/i.test(html)) return null;
  const urls = [...html.matchAll(/\b(?:href|src)\s*=\s*"([^"]*)"/gi)].map((m) => m[1]!.replace(/&amp;/g, "&"));
  if (!urls.length || /\b(?:href|src)\s*=\s*[^"\s]/i.test(html)) return null;
  return urls.every((u) => siteLink(u)) ? html : null;
}

// ---------------------------------------------------------------------------------------------------------------------
// start_business_page_claim
// ---------------------------------------------------------------------------------------------------------------------

const WAYS = ["business_email", "domain_email", "website_badge", "whatsapp", "business_document"] as const;
type Way = (typeof WAYS)[number];
const WAY_OF: Record<string, Way> = {
  email_firma: "business_email",
  email_domeniu: "domain_email",
  insigna: "website_badge",
  whatsapp: "whatsapp",
  act_firma: "business_document",
};

const HOW: Record<Way, string> = {
  business_email: `Call ${SEND} with the ticket and the business's email address exactly as it appears on the business's page. The confirmation link is sent to that address.`,
  domain_email: `Call ${SEND} with the ticket and an email address on the domain of the business's website (the website shown on its page). The confirmation link is sent to that address.`,
  website_badge: `Put html_snippet on a page of the business's website, as a visible link, then call ${VERIFY} with the ticket and that page's address.`,
  whatsapp: "A person at the business opens link in a browser and sends the code shown there over WhatsApp from the business's mobile number.",
  business_document: "A person at the business opens link in a browser and uploads a document of the business there.",
};

export const startInput = z
  .object({
    claim_url: z.string().max(300).describe("The claim_url of a result of find_business_page, unchanged."),
  })
  .strict();

export const startOutput = z.object({
  business: z.object({
    name: z.string().describe("Business name as shown on the page."),
    trade_and_town: z.string().describe("Trade and town as shown on the page."),
    page_url: z.string().describe("Public page of the business."),
  }),
  state: z.enum(STATES).describe(STATE_DESCRIPTION),
  ticket: z.string().nullable().describe("Opaque ticket for the other claim tools, valid 7 days; null when the page is not claimable. Pass it back unchanged."),
  ticket_expires_at: z.string().nullable().describe("When the ticket expires (ISO 8601)."),
  ways: z.array(
    z.object({
      way: z.enum(WAYS),
      done_by: z.enum(["assistant", "person"]).describe("person: only a person at the business can do it, in a browser, at link."),
      how: z.string().describe("What to do, in English."),
      html_snippet: z.string().nullable().describe("For website_badge: the HTML to put on a page of the business's website."),
      link: z.string().nullable().describe("For ways done by a person: the link they open in a browser."),
    }),
  ),
  next_step: z.string().describe("What happens next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
  guide_url: z.string().describe("Guide for businesses, in Romanian."),
});
export type StartOutput = z.infer<typeof startOutput>;

const upstreamStart = z.object({
  ok: z.literal(true),
  firma: z.object({ nume: plainText(300), unde: plainText(300), pagina: siteUrl }),
  stare: z.enum(UPSTREAM_STATES),
  bilet: z.string().regex(TOKEN).optional(),
  bilet_expira: plainText(40).optional(),
  cai: z
    .array(z.object({ fel: z.string().max(40), doar_omul: z.boolean().optional(), link: siteUrl.optional(), cod_html: z.string().max(4000).optional() }))
    .max(10)
    .optional(),
  urmatorul_pas: plainText(1000),
});

const CLAIMABLE_NEXT =
  "Choose one of the ways together with the person at the business. Whichever way is used, the claim is finished only by that person: " +
  "they open the emailed link in a browser, read the Terms and press the button there.";

export function mapStart(body: unknown): StartOutput | null {
  const p = upstreamStart.safeParse(body);
  if (!p.success) return null;
  const u = p.data;
  const state = STATE_OF[u.stare];
  const open = state === "claimable";
  if (open !== Boolean(u.bilet)) return null;
  const ways: StartOutput["ways"] = [];
  for (const c of open ? (u.cai ?? []) : []) {
    const way = WAY_OF[c.fel];
    if (!way) continue; // a way this version does not know: left out, never guessed
    const snippet = way === "website_badge" ? safeSnippet(c.cod_html ?? "") : null;
    if (way === "website_badge" && !snippet) return null;
    const byPerson = c.doar_omul === true;
    if (byPerson && !c.link) return null;
    ways.push({ way, done_by: byPerson ? "person" : "assistant", how: HOW[way], html_snippet: snippet, link: byPerson ? c.link! : null });
  }
  return {
    business: { name: u.firma.nume, trade_and_town: u.firma.unde, page_url: u.firma.pagina },
    state,
    ticket: open ? u.bilet! : null,
    ticket_expires_at: open ? (u.bilet_expira ?? null) : null,
    ways,
    next_step: open ? CLAIMABLE_NEXT : stateNextStep(state),
    next_step_ro: u.urmatorul_pas,
    guide_url: GUIDE_URL,
  };
}

export async function startClaim(args: z.infer<typeof startInput>, deps: ToolDeps, caller: Caller): Promise<Result<StartOutput>> {
  const firma = args.claim_url.trim();
  if (!firma || /[\s@]/.test(firma) || (/^https?:/i.test(firma) && !siteLink(firma))) {
    return { ok: false, error: mapClaimError(422, { ok: false, cod: "firma_invalida", eroare: "" }, null) };
  }
  const body: Record<string, string> = { firma };
  if (caller.clientName) body["agent"] = caller.clientName;
  return step(deps, caller, PATHS.start, { body }, mapStart);
}

// ---------------------------------------------------------------------------------------------------------------------
// send_claim_email
// ---------------------------------------------------------------------------------------------------------------------

export const sendInput = z
  .object({
    ticket: token(`The ticket returned by ${START}, unchanged.`),
    email: z
      .string()
      .max(254)
      .describe(
        "Without badge_proof: the business's email address exactly as it appears on the business's page, or an address on the domain of the business's website. " +
          "With badge_proof: the email address of the person at the business who will sign in.",
      ),
    badge_proof: token(`Only after ${VERIFY} found the badge: the badge_proof it returned, unchanged.`).optional(),
  })
  .strict();

export const sendOutput = z.object({
  sent: z.literal(true),
  sent_to: z.string().describe("The address the email went to, partly masked."),
  next_step: z.string().describe("What the person at the business does next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
});
export type SendOutput = z.infer<typeof sendOutput>;

const upstreamSent = z.object({ ok: z.literal(true), trimis: z.literal(true), catre: plainText(254), urmatorul_pas: plainText(1000) });

export function mapSent(body: unknown): SendOutput | null {
  const p = upstreamSent.safeParse(body);
  if (!p.success) return null;
  return {
    sent: true,
    sent_to: p.data.catre,
    next_step:
      "The person at the business opens the link from the email in a browser, reads the Terms and presses the button there. The link is valid for 24 hours. " +
      "No tool can do this step.",
    next_step_ro: p.data.urmatorul_pas,
  };
}

export async function sendClaimEmail(args: z.infer<typeof sendInput>, deps: ToolDeps, caller: Caller): Promise<Result<SendOutput>> {
  const bilet = args.ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_TICKET };
  const email = cleanEmail(args.email);
  if (!email) return { ok: false, error: mapClaimError(422, { ok: false, cod: "email_invalid", eroare: "" }, null) };
  const dovada = args.badge_proof?.trim();
  if (dovada === undefined || dovada === "") return step(deps, caller, PATHS.email, { body: { bilet, email } }, mapSent);
  if (!TOKEN.test(dovada)) return { ok: false, error: mapClaimError(401, { ok: false, cod: "dovada_invalida", eroare: "" }, null) };
  return step(deps, caller, PATHS.badgeEmail, { body: { bilet, dovada, email } }, mapSent);
}

// ---------------------------------------------------------------------------------------------------------------------
// verify_website_badge
// ---------------------------------------------------------------------------------------------------------------------

export const verifyInput = z
  .object({
    ticket: token(`The ticket returned by ${START}, unchanged.`),
    page_url: z.string().max(300).describe("Address of the page on the business's own website where html_snippet was put."),
  })
  .strict();

export const verifyOutput = z.object({
  found: z.boolean(),
  found_on: z.string().nullable().describe("The page of the business's website where the badge was found."),
  badge_proof: z.string().nullable().describe(`Opaque proof for ${SEND}, valid one hour. Pass it back unchanged.`),
  reason: z.enum(["not_found", "could_not_read"]).nullable().describe("Why the badge was not found: it is not on the page, or the website could not be read."),
  next_step: z.string().describe("What to do next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
});
export type VerifyOutput = z.infer<typeof verifyOutput>;

const upstreamVerify = z.union([
  z.object({ ok: z.literal(true), gasita: z.literal(true), pagina_gasita: plainText(500), dovada: z.string().regex(TOKEN), urmatorul_pas: plainText(1000) }),
  z.object({ ok: z.literal(true), gasita: z.literal(false), motiv: z.enum(["negasita", "nesigur"]), urmatorul_pas: plainText(1000) }),
]);

export function mapVerify(body: unknown): VerifyOutput | null {
  const p = upstreamVerify.safeParse(body);
  if (!p.success) return null;
  const u = p.data;
  if (u.gasita) {
    if (!cleanPageUrl(u.pagina_gasita)) return null;
    return {
      found: true,
      found_on: u.pagina_gasita,
      badge_proof: u.dovada,
      reason: null,
      next_step: `Call ${SEND} with the ticket, this badge_proof and the email address of the person at the business. The sign-in link is sent there. The proof is valid for one hour.`,
      next_step_ro: u.urmatorul_pas,
    };
  }
  const notFound = u.motiv === "negasita";
  return {
    found: false,
    found_on: null,
    badge_proof: null,
    reason: notFound ? "not_found" : "could_not_read",
    next_step: notFound
      ? "The code was not found on the page. Check that html_snippet is on the page that was sent, as a visible link, then call the tool again."
      : "The business's website could not be read right now. Try again in a few minutes.",
    next_step_ro: u.urmatorul_pas,
  };
}

export async function verifyBadge(args: z.infer<typeof verifyInput>, deps: ToolDeps, caller: Caller): Promise<Result<VerifyOutput>> {
  const bilet = args.ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_TICKET };
  const pagina = cleanPageUrl(args.page_url);
  if (!pagina) {
    return {
      ok: false,
      error: { code: "invalid_page_url", message: "page_url must be a whole http or https address, at most 300 characters.", next_action: "Call the tool again with the address of the page on the business's website where the snippet was put." },
    };
  }
  return step(deps, caller, PATHS.badge, { body: { bilet, pagina } }, mapVerify);
}

// ---------------------------------------------------------------------------------------------------------------------
// get_claim_status
// ---------------------------------------------------------------------------------------------------------------------

export const statusInput = z.object({ ticket: token(`The ticket returned by ${START}, unchanged.`) }).strict();

export const statusOutput = z.object({
  state: z.enum(STATES).describe(`${STATE_DESCRIPTION} has_account after a claim was started means the person finished it.`),
  next_step: z.string().describe("What it means for the person at the business, in English."),
});
export type StatusOutput = z.infer<typeof statusOutput>;

const upstreamStatus = z.object({ ok: z.literal(true), stare: z.enum(UPSTREAM_STATES) });

export function mapStatus(body: unknown): StatusOutput | null {
  const p = upstreamStatus.safeParse(body);
  if (!p.success) return null;
  const state = STATE_OF[p.data.stare];
  return {
    state,
    next_step:
      state === "claimable"
        ? "The page is still open: nobody has finished the claim yet. If a link was sent, the person at the business opens it in a browser, reads the Terms and presses the button."
        : stateNextStep(state),
  };
}

export async function claimStatus(args: z.infer<typeof statusInput>, deps: ToolDeps, caller: Caller): Promise<Result<StatusOutput>> {
  const bilet = args.ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_TICKET };
  return step(deps, caller, PATHS.state, { params: { bilet } }, mapStatus);
}

// ---------------------------------------------------------------------------------------------------------------------
// The tool modules
// ---------------------------------------------------------------------------------------------------------------------

const answer = <T extends Record<string, unknown>>(r: Result<T>) => (r.ok ? okResult(r.data) : errorResult(r.error));
const PERSON_FINISHES =
  "The claim itself is always finished by a person at the business, in a browser: they open the emailed link, read the Terms and press the button.";

export const startClaimTool: ToolModule = {
  name: START,
  title: "Start claiming a business page",
  summary: "Shows the ways a business can prove a page is its own (its email, its website, WhatsApp, a document) and returns a ticket for the next steps. Sends nothing.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      START,
      {
        title: "Start claiming a business page",
        description:
          "Starts the claim of a business's page on VreauEstimare.ro for a person at that business. Takes the claim_url of a result of find_business_page. " +
          "Returns the page's state, the ways the business can prove the page is its own (the business's email address, an address on its website's domain, " +
          "a badge on its website, WhatsApp, a document) and a ticket for the other claim tools. It sends nothing and changes nothing. " +
          PERSON_FINISHES,
        inputSchema: startInput,
        outputSchema: startOutput,
        annotations: annotations("Start claiming a business page", { readOnly: true, idempotent: true }),
      },
      async (args, ctx: ServerContext) => answer(await startClaim(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const sendClaimEmailTool: ToolModule = {
  name: SEND,
  title: "Send the claim confirmation email",
  summary: "Sends one email with the confirmation link to the business's own address, or, after the badge was found on the business's website, to the person's address.",
  readOnly: false,
  register(server, deps) {
    server.registerTool(
      SEND,
      {
        title: "Send the claim confirmation email",
        description:
          "Makes VreauEstimare.ro send one email with a confirmation link for the claim. Use it only when the person at the business asked for it and gave the address. " +
          "Without badge_proof the email goes out only if the address is the business's own address as it appears on its page, or an address on the domain of the " +
          "business's website; any other address is refused and nothing is sent. With a badge_proof from verify_website_badge the sign-in link goes to the address given. " +
          "At most two links a day go to one address. " +
          PERSON_FINISHES,
        inputSchema: sendInput,
        outputSchema: sendOutput,
        annotations: annotations("Send the claim confirmation email", { readOnly: false, idempotent: false }),
      },
      async (args, ctx: ServerContext) => answer(await sendClaimEmail(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const verifyBadgeTool: ToolModule = {
  name: VERIFY,
  title: "Check the badge on the business's website",
  summary: "Checks that the snippet from the claim's start is on a page of the business's own website and returns a proof for the sign-in email.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      VERIFY,
      {
        title: "Check the badge on the business's website",
        description:
          "Checks that the html_snippet returned by start_business_page_claim is on a page of the business's own website (the website shown on its VreauEstimare.ro page). " +
          "VreauEstimare.ro reads that page once. When the badge is found it returns a badge_proof, valid one hour, for send_claim_email. It changes nothing.",
        inputSchema: verifyInput,
        outputSchema: verifyOutput,
        annotations: annotations("Check the badge on the business's website", { readOnly: true, idempotent: false }),
      },
      async (args, ctx: ServerContext) => answer(await verifyBadge(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const claimStatusTool: ToolModule = {
  name: STATUS,
  title: "See the state of a claim",
  summary: "Tells the state of the page a ticket was issued for: still claimable, or already has an account.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      STATUS,
      {
        title: "See the state of a claim",
        description:
          "Returns the current state of the page a ticket was issued for. After the person at the business finished the claim in the browser, the state is has_account.",
        inputSchema: statusInput,
        outputSchema: statusOutput,
        annotations: annotations("See the state of a claim", { readOnly: true, idempotent: true }),
      },
      async (args, ctx: ServerContext) => answer(await claimStatus(args, deps, callerOf(deps, ctx))),
    );
  },
};
