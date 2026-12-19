/**
 * The sign-up tools, over the API's sign-up routes (GET and POST /api/agent/inscriere and below): for a business that
 * has no page on VreauEstimare.ro yet. List what can be chosen, start by the business's tax id (CUI), check the details
 * without saving anything, send the sign-up (the one tool that makes an email leave), and read where it stands.
 *
 * What is never here: the last step. The person at the business opens the emailed link in a browser, reads and accepts
 * the Terms, passes the anti-robot check and presses the button. No tool does any of that, and none opens the link.
 *
 * Nothing in these tools or their texts speaks of a price or a plan: that is only for get_business_page_plans.
 *
 * The start ticket and the status ticket are opaque signed values from the API. This server keeps nothing between
 * calls: the assistant passes them back. A ticket is never logged and never put in an error message: every error text
 * below is fixed, built from no input.
 */
import * as z from "zod";
import type { ServerContext } from "@modelcontextprotocol/server";
import { CONTACT_EMAIL, GUIDE_URL, UPSTREAM_BASE } from "../meta";
import { callUpstream, type Caller } from "../upstream";
import { normalizeTaxId } from "../validate";
import { cleanEmail, TOKEN } from "./claim";
import { plainText, readJson, siteUrl } from "./find_business_page";
import { annotations, callerOf, errorResult, okResult, type ToolDeps, type ToolError, type ToolModule } from "./types";

export const PATHS = {
  lists: "/api/agent/inscriere/liste",
  start: "/api/agent/inscriere",
  check: "/api/agent/inscriere/verifica",
  send: "/api/agent/inscriere/trimite",
  state: "/api/agent/inscriere/stare",
} as const;

export const LISTS = "list_signup_options";
export const START = "start_business_signup";
export const CHECK = "check_business_signup";
export const SEND = "send_signup_email";
export const STATUS = "get_signup_status";

type Result<T> = { ok: true; data: T } | { ok: false; error: ToolError };
type Tool = "lists" | "start" | "check" | "send" | "state";

const FIND = "find_business_page";
const CLAIM_START = "start_business_page_claim";

const PERSON_FINISHES =
  "The sign-up is always finished by a person at the business, in a browser: they open the emailed link, read and accept the Terms, pass the anti-robot check and press the button.";
const FROM_THE_PERSON =
  "Every detail comes from the person at the business. Never invent or guess a phone number, an address or an email address: ask for what is missing.";

// ---------------------------------------------------------------------------------------------------------------------
// The fields
// ---------------------------------------------------------------------------------------------------------------------

/** The sign-up's fields in English, from the site's own rules (the site checks them again and has the last word). */
const FIELDS = [
  { name: "company_name", where: "details", required: true, rule: "The business name as registered, at most 120 characters." },
  { name: "entity_type", where: "details", required: true, rule: "The legal form: PFA, SRL, II or Other. It must match the form the business name spells." },
  { name: "city_slug", where: "details", required: true, rule: `The slug of the town where the business works, from ${LISTS} (towns).` },
  { name: "niche_slug", where: "details", required: true, rule: `The slug of the business's field of activity, from ${LISTS} (fields_of_activity).` },
  { name: "address", where: "details", required: true, rule: "The business's address, 5 to 300 characters." },
  { name: "phone", where: "details", required: true, rule: "The business's phone number, at least 7 digits, at most 40 characters." },
  { name: "short_description", where: "details", required: true, rule: "What the business does, 20 to 500 characters." },
  { name: "whatsapp", where: "details", required: false, rule: "da or nu (Romanian for yes or no): whether clients can write on WhatsApp at that phone number. Ask the person; leave it out if unsure (the default is nu)." },
  { name: "website", where: "details", required: false, rule: "The business's website, at most 300 characters." },
  { name: "long_description", where: "details", required: false, rule: "A longer description, best left out: the whole request is limited to about 4 KB. The person can write it later, in the business's account." },
  { name: "email", where: "email", required: true, rule: "A separate input, not part of details: the email address of the person at the business. The confirmation link goes there." },
] as const;

const fieldsOutput = z
  .array(
    z.object({
      name: z.string(),
      where: z.enum(["details", "email"]).describe("details: a key of the details input. email: the separate email input."),
      required: z.boolean(),
      rule: z.string().describe("The rule for the field, in English."),
    }),
  )
  .describe("The fields to collect from the person, required and optional.");

const slug = z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}$/);
const options = z.array(z.object({ slug: z.string(), name: z.string() }));

// ---------------------------------------------------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------------------------------------------------

const UNAVAILABLE: ToolError = {
  code: "upstream_unavailable",
  message: "VreauEstimare.ro is not available right now. Nothing was sent.",
  next_action: "Try again in a few minutes with the same input.",
};

const UNEXPECTED: ToolError = {
  code: "upstream_unexpected",
  message: "VreauEstimare.ro answered in an unexpected format.",
  next_action: `Try again later, or a person at the business follows the guide at ${GUIDE_URL} in a browser.`,
};

/** The send's answer was lost or not understood: the email may have left. */
const SEND_UNCONFIRMED: ToolError = {
  code: "send_unconfirmed",
  message: "The answer of VreauEstimare.ro to the send was lost or not understood, so it is not known whether the email was sent.",
  next_action:
    "Do not send again at once. Ask the person to look for the email in Inbox and Spam. If it is there, they open the link. " +
    "If it is not there after a few minutes, tell the person, then call the tool again with the same input: only one email a day is sent for one business.",
};

const BAD_TICKET: ToolError = {
  code: "invalid_ticket",
  message: `ticket must be the ticket value returned by ${START}, unchanged.`,
  next_action: `Call ${START} to get a ticket.`,
};

const BAD_STATUS_TICKET: ToolError = {
  code: "invalid_status_ticket",
  message: `status_ticket must be the status_ticket value returned by ${SEND}, unchanged.`,
  next_action: `Use the status_ticket that ${SEND} returned. If there is none, the sign-up was not sent.`,
};

const BAD_TAX_ID: ToolError = {
  code: "invalid_tax_id",
  message: "tax_id must be a Romanian tax id (CUI): 2 to 10 digits, with or without RO in front, with a correct control digit.",
  next_action: "Ask the person for the tax id exactly as it appears on the business's registration documents.",
};

const BAD_EMAIL: ToolError = {
  code: "invalid_email",
  message: "The email address is not a whole address of the form name@domain.",
  next_action: "Ask the person for their email address and call the tool again. Never guess an address.",
};

const upstreamError = z.object({ ok: z.literal(false), cod: z.string(), eroare: z.string() });

function retrySeconds(header: string | null): number {
  const n = Number.parseInt(header ?? "", 10);
  return Number.isFinite(n) && n > 0 ? Math.min(n, 86_400) : 60;
}

/**
 * An HTTP error of the sign-up routes as a tool error with a next action. Fixed texts only: nothing of the request, and
 * no ticket, is ever put in one. `tool` says which route answered (the same code can mean another thing on another route).
 */
export function mapSignupError(status: number, body: unknown, retryAfterHeader: string | null, tool: Tool): ToolError {
  const e = upstreamError.safeParse(body).data;
  const seconds = retrySeconds(retryAfterHeader);
  const browser = `A person at the business signs up in a browser at ${UPSTREAM_BASE}/inscriere, or follows the guide at ${GUIDE_URL}.`;
  switch (e?.cod) {
    case "oprit":
      return { code: "signup_switched_off", message: "Signing up through assistants is switched off at the moment.", next_action: browser };
    case "cerere_din_alt_site":
      return {
        code: "request_refused",
        message: "VreauEstimare.ro refused the request because it looked like it came from the page of another site.",
        next_action: "Try once more. If it is refused again, a person at the business follows the guide in a browser.",
      };
    case "corp_nu_e_json":
    case "corp_invalid":
    case "parametru_necunoscut":
      return {
        code: "upstream_refused",
        message: "VreauEstimare.ro did not accept the form of the request.",
        next_action: `Try again later. If it keeps failing, report it at the project's repository, and meanwhile a person at the business follows the guide at ${GUIDE_URL}.`,
      };
    case "camp_necunoscut":
      return {
        code: "unknown_field",
        message: "A field was sent that the sign-up does not take.",
        next_action: `Call ${LISTS} for the fields and send only those.`,
      };
    case "lipseste_campul":
      return {
        code: "missing_field",
        message: "A field that this step needs is missing.",
        next_action: `Call ${LISTS} for the fields, ask the person for what is missing and call the tool again.`,
      };
    case "camp_invalid":
      return {
        code: "invalid_field",
        message: "A field is not text, or it is too long.",
        next_action: "Send every field as text and shorten the long ones. A long description can be left out: the person can write it later in the business's account.",
      };
    case "corp_prea_mare":
      return {
        code: "body_too_large",
        message: "The request is too large for VreauEstimare.ro (about 4 KB at most).",
        next_action: "Shorten the descriptions, or leave long_description out: the person can write it later in the business's account.",
      };
    case "cui_invalid":
      return BAD_TAX_ID;
    case "cui_negasit":
      return {
        code: "tax_id_not_found",
        message: "The tax id is not in the public register of the tax administration.",
        next_action:
          "Check the digits with the person. A business that was only just founded may not be in the register yet: " +
          `then a person at the business signs up in a browser at ${UPSTREAM_BASE}/inscriere.`,
      };
    case "registru_indisponibil":
      return {
        code: "register_unavailable",
        message: "The public register cannot be reached right now, so the business cannot be checked. No ticket was given.",
        next_action: `Try again in a few minutes with the same tax id. Do not try another tax id in its place.`,
        retry_after_seconds: seconds,
      };
    case "firma_inactiva":
      return {
        code: "business_inactive",
        message: "The business is inactive or deregistered in the public register, so it cannot be signed up.",
        next_action: "Tell the person. Check with them that the tax id is the right one.",
      };
    case "firma_are_pagina":
      return {
        code: "business_has_page",
        message:
          "A page for this business already exists on VreauEstimare.ro (found by its tax id, or by the phone number in the same town and field of activity), so it is not signed up a second time.",
        next_action:
          `Claim the page instead: call ${FIND} with the tax id, and when the result can be claimed continue with ${CLAIM_START} and the claim_url of the result. ` +
          `The page can be matched by its phone number, so the tax id search may find nothing: then search by name and town. If there is still no page, a person at the business writes to ${CONTACT_EMAIL}. Do not retry the sign-up.`,
      };
    case "inscriere_confirmata":
      return {
        code: "signup_already_confirmed",
        message: "A person at this business already confirmed its sign-up.",
        next_action: `If you have the status_ticket from ${SEND}, call ${STATUS}. Otherwise a person at the business signs in at ${UPSTREAM_BASE}/login with their email address.`,
      };
    case "nu_se_poate_inscrie":
      return {
        code: "cannot_sign_up_online",
        message: "This business cannot be signed up online.",
        next_action: `A person at the business writes to ${CONTACT_EMAIL}. Do not try again.`,
      };
    case "bilet_invalid":
      return tool === "state"
        ? { code: "invalid_status_ticket", message: "The status ticket is not valid or has expired (it lasts 30 days).", next_action: `The status_ticket comes from ${SEND}. Without a valid one the state cannot be read.` }
        : { code: "invalid_ticket", message: "The ticket is not valid or has expired (a ticket lasts 24 hours).", next_action: `Call ${START} again to get a new ticket.` };
    case "email_invalid":
      return BAD_EMAIL;
    case "date_invalide":
      return {
        code: "invalid_details",
        message: "Some details were refused by the site's checks, so nothing was sent.",
        next_action: `Call ${CHECK} with the same ticket, the same details and the email address, to see which fields to fix (the email address too can be the problem), ask the person for the right values, then send again. Never guess a value.`,
      };
    case "inscriere_deja_trimisa":
      return {
        code: "signup_already_sent",
        message: "The sign-up of this business was already sent in the last 30 days, so no other email was sent.",
        next_action: `The person at the business opens the link from the email they received. If you have the status_ticket from ${SEND}, call ${STATUS}. Otherwise the person signs in at ${UPSTREAM_BASE}/login with their email address after confirming.`,
      };
    case "trimis_deja_azi":
      return {
        code: "address_already_mailed_today",
        message: "This email address already received the maximum number of emails for today, so nothing was sent.",
        next_action: "The person looks for the email in Inbox and Spam. Otherwise try again tomorrow.",
        retry_after_seconds: seconds,
      };
    case "prea_multe_cereri":
      return {
        code: "rate_limited",
        message: "Too many requests from this address, or too many sign-ups were sent at this time.",
        next_action: `Wait ${seconds} seconds, then call the tool again with the same input.`,
        retry_after_seconds: seconds,
      };
    case "email_netrimis":
      return { code: "email_not_sent", message: "The email could not be sent right now. No sign-up was recorded as sent.", next_action: "Try again in a few minutes with the same input." };
    case "baza_indisponibila":
      return UNAVAILABLE;
  }
  if (status === 429) {
    return { code: "rate_limited", message: "Too many requests from this address.", next_action: `Wait ${seconds} seconds, then call the tool again with the same input.`, retry_after_seconds: seconds };
  }
  if (status >= 500) return tool === "send" ? SEND_UNCONFIRMED : UNAVAILABLE;
  return {
    code: "upstream_refused",
    message: `VreauEstimare.ro refused the request (HTTP ${status}).`,
    next_action: `Check the input against the tool's description and try once more; if it fails again, follow the guide at ${GUIDE_URL}.`,
  };
}

// ---------------------------------------------------------------------------------------------------------------------
// One call to a route
// ---------------------------------------------------------------------------------------------------------------------

type Raw = { status: number; body: unknown; retryAfter: string | null };
type Body = Record<string, string | Record<string, string>>;

/** One call to a sign-up route; null when the network failed or timed out. Nothing about the request is logged. */
async function raw(deps: ToolDeps, caller: Caller, path: string, how: { params?: Record<string, string>; body?: Body }): Promise<Raw | null> {
  let res: Response;
  try {
    res = await callUpstream(deps.env, path, how.params ?? {}, caller, how.body);
  } catch {
    return null;
  }
  return { status: res.status, body: await readJson(res), retryAfter: res.headers.get("Retry-After") };
}

/** A 200 body mapped to the tool's output, any other status to a tool error. */
async function step<T>(
  deps: ToolDeps, caller: Caller, tool: Tool, path: string, how: { params?: Record<string, string>; body?: Body }, map: (body: unknown) => T | null,
): Promise<Result<T>> {
  const r = await raw(deps, caller, path, how);
  if (!r) return { ok: false, error: tool === "send" ? SEND_UNCONFIRMED : UNAVAILABLE };
  if (r.status !== 200) return { ok: false, error: mapSignupError(r.status, r.body, r.retryAfter, tool) };
  const data = map(r.body);
  return data ? { ok: true, data } : { ok: false, error: tool === "send" ? SEND_UNCONFIRMED : UNEXPECTED };
}

const answer = <T extends Record<string, unknown>>(r: Result<T>) => (r.ok ? okResult(r.data) : errorResult(r.error));

// ---------------------------------------------------------------------------------------------------------------------
// list_signup_options
// ---------------------------------------------------------------------------------------------------------------------

export const listsInput = z.object({}).strict();

export const listsOutput = z.object({
  towns: options.describe("The towns a business can choose. Pass the slug as city_slug."),
  fields_of_activity: options.describe("The fields of activity a business can choose. Pass the slug as niche_slug."),
  fields: fieldsOutput,
  next_step: z.string().describe("What to do next, in English."),
});
export type ListsOutput = z.infer<typeof listsOutput>;

const named = z.array(z.object({ slug, nume: plainText(120) })).max(1000);
const upstreamLists = z.object({ ok: z.literal(true), orase: named, domenii: named });

export function mapLists(body: unknown): ListsOutput | null {
  const p = upstreamLists.safeParse(body);
  if (!p.success) return null;
  const pick = (rows: z.infer<typeof named>) => rows.map((r) => ({ slug: r.slug, name: r.nume }));
  return {
    towns: pick(p.data.orase),
    fields_of_activity: pick(p.data.domenii),
    fields: FIELDS.map((f) => ({ ...f })),
    next_step:
      "Choose only an entry that matches what the person said, and ask the person to pick when two entries are close. " +
      `If no entry matches their town or field, tell the person the business cannot be signed up through the assistant, and that they can sign up in a browser at ${UPSTREAM_BASE}/inscriere. Never pick the nearest entry to get on. ` +
      `To sign up a business, call ${START} with its tax id.`,
  };
}

export async function listOptions(deps: ToolDeps, caller: Caller): Promise<Result<ListsOutput>> {
  return step(deps, caller, "lists", PATHS.lists, {}, mapLists);
}

// ---------------------------------------------------------------------------------------------------------------------
// start_business_signup
// ---------------------------------------------------------------------------------------------------------------------

export const startInput = z
  .object({
    tax_id: z.string().max(40).describe("Romanian tax id (CUI) of the business, as the person gives it: digits only, with or without RO in front."),
  })
  .strict();

export const startOutput = z.object({
  business: z.object({
    tax_id: z.string(),
    official_name: z.string().describe("The business name in the public register."),
    town: z.string().nullable().describe("The town in the public register; null when the register has none."),
  }),
  fields: fieldsOutput,
  fields_ro: z.record(z.string(), z.string()).describe("The site's own rule for each field, in Romanian."),
  ticket: z.string().describe("Opaque ticket for the other sign-up tools, valid 24 hours. Pass it back unchanged."),
  ticket_expires_at: z.string().describe("When the ticket expires (ISO 8601)."),
  next_step: z.string().describe("What to do next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
  guide_url: z.string().describe("Guide for businesses, in Romanian."),
});
export type StartOutput = z.infer<typeof startOutput>;

const upstreamStart = z.object({
  ok: z.literal(true),
  firma: z.object({ cui: plainText(20), nume_oficial: plainText(300), oras: plainText(300).nullable() }),
  campuri: z.record(z.string().regex(/^[a-z_]{1,40}$/), plainText(400)),
  bilet: z.string().regex(TOKEN),
  bilet_expira: plainText(40),
  urmatorul_pas: plainText(1000),
  ghid: siteUrl,
});

export function mapStart(body: unknown): StartOutput | null {
  const p = upstreamStart.safeParse(body);
  if (!p.success || Object.keys(p.data.campuri).length > 30) return null;
  const u = p.data;
  return {
    business: { tax_id: u.firma.cui, official_name: u.firma.nume_oficial, town: u.firma.oras },
    fields: FIELDS.map((f) => ({ ...f })),
    fields_ro: u.campuri,
    ticket: u.bilet,
    ticket_expires_at: u.bilet_expira,
    next_step:
      "Ask the person at the business for the details in fields. Do not invent any of them. The register's name and town are only for the person to confirm: use the business name and town as the person gives them. " +
      `Call ${LISTS} for the slugs of the town and the field of activity, then ${CHECK} with the details. ` +
      `When they pass, show the person the details and the email address, get their go-ahead, and only then call ${SEND}. ${PERSON_FINISHES}`,
    next_step_ro: u.urmatorul_pas,
    guide_url: GUIDE_URL,
  };
}

export async function startSignup(args: z.infer<typeof startInput>, deps: ToolDeps, caller: Caller): Promise<Result<StartOutput>> {
  const typed = args.tax_id.replace(/\p{Cc}+/gu, " ").trim();
  const cui = typed.includes("@") ? null : normalizeTaxId(typed);
  if (!cui) return { ok: false, error: BAD_TAX_ID };
  const body: Body = { cui };
  if (caller.clientName) body["agent"] = caller.clientName;
  return step(deps, caller, "start", PATHS.start, { body }, mapStart);
}

// ---------------------------------------------------------------------------------------------------------------------
// The details and the email, for check_business_signup and send_signup_email
// ---------------------------------------------------------------------------------------------------------------------

const detailsInput = z
  .object({
    company_name: z.string().max(200).optional().describe("The business name as registered, as the person gives it."),
    entity_type: z.string().max(20).optional().describe("The legal form: PFA, SRL, II or Other."),
    city_slug: z.string().max(80).optional().describe(`The slug of the town, from ${LISTS}.`),
    niche_slug: z.string().max(80).optional().describe(`The slug of the field of activity, from ${LISTS}.`),
    address: z.string().max(400).optional().describe("The business's address, as the person gives it. Never invent one."),
    phone: z.string().max(60).optional().describe("The business's phone number, as the person gives it. Never invent one."),
    whatsapp: z.string().max(10).optional().describe("da or nu: whether clients can write on WhatsApp at that phone number. Ask the person; leave it out if unsure."),
    website: z.string().max(400).optional().describe("The business's website, if the person has one."),
    short_description: z.string().max(700).optional().describe("What the business does, in the person's words."),
    long_description: z
      .string()
      .max(2000)
      .optional()
      .describe("A longer description. Best left out: the whole request is limited to about 4 KB, and the person can write it later in the business's account."),
  })
  .strict()
  .describe(
    `The business's details, from the person at the business, after ${START}. Required: company_name, entity_type, city_slug, niche_slug, address, phone, short_description. ` +
      `The fields are listed by ${LISTS}.`,
  );

const ticketInput = z.string().max(1024).describe(`The ticket returned by ${START}, unchanged.`);

type Details = z.infer<typeof detailsInput>;

/** The details without the keys that are not set, so the site sees only what the person gave. */
function detailsBody(details: Details): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(details)) if (typeof v === "string") out[k] = v;
  return out;
}

// ---------------------------------------------------------------------------------------------------------------------
// check_business_signup
// ---------------------------------------------------------------------------------------------------------------------

export const checkInput = z
  .object({
    ticket: ticketInput,
    details: detailsInput,
    email: z
      .string()
      .max(254)
      .optional()
      .describe("The email address of the person at the business, as the person gives it. Pass it, so that the address is checked too before the person's go-ahead. Leave it out only if the person has not given one yet."),
  })
  .strict();

export const checkOutput = z.object({
  valid: z.boolean().describe("True when the site's checks found nothing to fix."),
  field_errors: z.array(z.object({ field: z.string(), message_ro: z.string() })).describe("One entry per field to fix, as worded by VreauEstimare.ro, in Romanian."),
  next_step: z.string().describe("What to do next, in English."),
});
export type CheckOutput = z.infer<typeof checkOutput>;

const checkedOk = z.object({ ok: z.literal(true), erori: z.record(z.string(), z.unknown()).optional() });
const checkedErrors = z.object({ ok: z.literal(false), cod: z.literal("date_invalide"), erori: z.record(z.string().regex(/^[a-z_]{1,40}$/), plainText(300)) });

const ALL_GOOD = `The details and the email address pass the site's checks. Show the person the details and the email address, get their go-ahead to send, then call ${SEND} with the same details and address.`;
const GOOD_NO_EMAIL = `The details pass the site's checks, but no email address was part of this check. Call ${CHECK} again with the person's email address before asking for their go-ahead, so a wrong address is found now.`;
const FIX_THESE = `Ask the person for the right value of each field in field_errors, never guess one, then call ${CHECK} again with the details and the email address.`;

/** `withEmail`: whether the check call carried an email address, which the site then checked too. */
export function mapChecked(status: number, body: unknown, withEmail = false): CheckOutput | null {
  if (status === 200) {
    return checkedOk.safeParse(body).success ? { valid: true, field_errors: [], next_step: withEmail ? ALL_GOOD : GOOD_NO_EMAIL } : null;
  }
  const p = checkedErrors.safeParse(body);
  if (status !== 422 || !p.success) return null;
  const entries = Object.entries(p.data.erori).slice(0, 20);
  if (!entries.length) return null;
  return { valid: false, field_errors: entries.map(([field, message_ro]) => ({ field, message_ro })), next_step: FIX_THESE };
}

export async function checkSignup(args: z.infer<typeof checkInput>, deps: ToolDeps, caller: Caller): Promise<Result<CheckOutput>> {
  const bilet = args.ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_TICKET };
  const body: Body = { bilet, date: detailsBody(args.details) };
  if (args.email !== undefined && args.email.trim() !== "") {
    const email = cleanEmail(args.email);
    if (!email) return { ok: false, error: BAD_EMAIL };
    body["email"] = email;
  }
  const r = await raw(deps, caller, PATHS.check, { body });
  if (!r) return { ok: false, error: UNAVAILABLE };
  const data = mapChecked(r.status, r.body, "email" in body);
  if (data) return { ok: true, data };
  if (r.status === 200 || (r.status === 422 && upstreamError.safeParse(r.body).data?.cod === "date_invalide")) return { ok: false, error: UNEXPECTED };
  return { ok: false, error: mapSignupError(r.status, r.body, r.retryAfter, "check") };
}

// ---------------------------------------------------------------------------------------------------------------------
// send_signup_email
// ---------------------------------------------------------------------------------------------------------------------

export const sendInput = z
  .object({
    ticket: ticketInput,
    details: detailsInput,
    email: z
      .string()
      .max(254)
      .describe("The email address of the person at the business, exactly as that person gave it. The confirmation link is sent here and nowhere else. Never guess or invent one."),
  })
  .strict();

export const sendOutput = z.object({
  sent: z.literal(true),
  sent_to: z.string().describe("The address the email went to, partly masked."),
  link_valid_for: z.string().describe("How long the emailed link works, as worded by VreauEstimare.ro, in Romanian."),
  status_ticket: z.string().describe(`Opaque ticket for ${STATUS}. Pass it back unchanged.`),
  status_ticket_expires_at: z.string().describe("When the status ticket expires (ISO 8601)."),
  next_step: z.string().describe("What the person at the business does next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
});
export type SendOutput = z.infer<typeof sendOutput>;

const upstreamSent = z.object({
  ok: z.literal(true),
  trimis: z.literal(true),
  catre: plainText(254),
  tine: plainText(60),
  bilet_stare: z.string().regex(TOKEN),
  bilet_stare_expira: plainText(40),
  urmatorul_pas: plainText(1000),
});

export function mapSent(body: unknown): SendOutput | null {
  const p = upstreamSent.safeParse(body);
  if (!p.success) return null;
  const u = p.data;
  return {
    sent: true,
    sent_to: u.catre,
    link_valid_for: u.tine,
    status_ticket: u.bilet_stare,
    status_ticket_expires_at: u.bilet_stare_expira,
    next_step:
      "The email was sent. The person at the business opens the link from it in a browser, reads and accepts the Terms, passes the anti-robot check and presses the button; " +
      `the link works for the time in link_valid_for. The business does not appear on the site before that. No tool can do this step. Keep status_ticket to follow the sign-up with ${STATUS}.`,
    next_step_ro: u.urmatorul_pas,
  };
}

export async function sendSignup(args: z.infer<typeof sendInput>, deps: ToolDeps, caller: Caller): Promise<Result<SendOutput>> {
  const bilet = args.ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_TICKET };
  const email = cleanEmail(args.email);
  if (!email) return { ok: false, error: BAD_EMAIL };
  return step(deps, caller, "send", PATHS.send, { body: { bilet, date: detailsBody(args.details), email } }, mapSent);
}

// ---------------------------------------------------------------------------------------------------------------------
// get_signup_status
// ---------------------------------------------------------------------------------------------------------------------

const STATES = ["not_sent", "waiting_for_confirmation", "waiting_for_approval", "approved", "not_approved"] as const;
type State = (typeof STATES)[number];
const STATE_OF: Record<string, State> = {
  netrimisa: "not_sent",
  asteapta_confirmarea: "waiting_for_confirmation",
  asteapta_aprobarea: "waiting_for_approval",
  aprobata: "approved",
  refuzata: "not_approved",
};

const NEXT: Record<State, string> = {
  not_sent: `The sign-up was not sent, or its draft expired. Start again with ${START}.`,
  waiting_for_confirmation:
    "The email was sent and the person at the business has not confirmed yet. They open the link from the email in a browser, read and accept the Terms, pass the anti-robot check and press the button. " +
    "If the link expired, the page it opens sends a new one. No tool can do this step.",
  waiting_for_approval: "The person at the business confirmed. The page appears on the site after VreauEstimare.ro approves it, and the person gets an email then.",
  approved: "The sign-up is approved. The person at the business completes the business's page in their account.",
  not_approved: `The sign-up was not approved. The person at the business sees the reason in their account, or writes to ${CONTACT_EMAIL}.`,
};

export const statusInput = z.object({ status_ticket: z.string().max(1024).describe(`The status_ticket returned by ${SEND}, unchanged.`) }).strict();

export const statusOutput = z.object({
  state: z
    .enum(STATES)
    .describe(
      "not_sent: no sign-up was sent. waiting_for_confirmation: the email was sent, the person has not confirmed. waiting_for_approval: the person confirmed. " +
        "approved: the sign-up is approved. not_approved: it was not approved.",
    ),
  next_step: z.string().describe("What it means for the person at the business, in English."),
  next_step_ro: z.string().describe("The same as worded by VreauEstimare.ro, in Romanian."),
});
export type StatusOutput = z.infer<typeof statusOutput>;

const upstreamState = z.object({ ok: z.literal(true), stare: z.enum(["netrimisa", "asteapta_confirmarea", "asteapta_aprobarea", "aprobata", "refuzata"]), urmatorul_pas: plainText(1000) });

export function mapState(body: unknown): StatusOutput | null {
  const p = upstreamState.safeParse(body);
  if (!p.success) return null;
  const state = STATE_OF[p.data.stare]!;
  return { state, next_step: NEXT[state], next_step_ro: p.data.urmatorul_pas };
}

export async function signupStatus(args: z.infer<typeof statusInput>, deps: ToolDeps, caller: Caller): Promise<Result<StatusOutput>> {
  const bilet = args.status_ticket.trim();
  if (!TOKEN.test(bilet)) return { ok: false, error: BAD_STATUS_TICKET };
  return step(deps, caller, "state", PATHS.state, { params: { bilet } }, mapState);
}

// ---------------------------------------------------------------------------------------------------------------------
// The tool modules
// ---------------------------------------------------------------------------------------------------------------------

const LISTS_TITLE = "See what a new business can choose when signing up";
const START_TITLE = "Start signing up a new business";
const CHECK_TITLE = "Check the details of a sign-up";
const SEND_TITLE = "Send the sign-up confirmation email";
const STATUS_TITLE = "See the state of a sign-up";

export const listSignupOptionsTool: ToolModule = {
  name: LISTS,
  title: LISTS_TITLE,
  summary: "Lists the towns and the fields of activity a new business can choose, and the fields to collect for a sign-up.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      LISTS,
      {
        title: LISTS_TITLE,
        description:
          "Returns the towns and the fields of activity (each with a slug) that a new business can choose when signing up on VreauEstimare.ro, " +
          "and the list of required and optional fields of a sign-up. It changes nothing. Call it before collecting the business's details, " +
          "so that city_slug and niche_slug are valid. Choose only an entry that matches what the person said; never pick the nearest one. If none matches, the business cannot be signed up through the assistant.",
        inputSchema: listsInput,
        outputSchema: listsOutput,
        annotations: annotations(LISTS_TITLE, { readOnly: true, idempotent: true }),
      },
      async (_args, ctx: ServerContext) => answer(await listOptions(deps, callerOf(deps, ctx))),
    );
  },
};

export const startSignupTool: ToolModule = {
  name: START,
  title: START_TITLE,
  summary: "Starts the sign-up of a business that has no page yet, by its tax id. Returns its official name and town and a ticket. Sends nothing.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      START,
      {
        title: START_TITLE,
        description:
          "Starts the sign-up of a business that does not have a page on VreauEstimare.ro yet, for a person at that business. Takes the business's Romanian tax id (CUI), which the person gives. " +
          "VreauEstimare.ro looks the business up in the public register and returns its official name and town, the fields to collect and a ticket valid 24 hours. " +
          "Only a business that is active in the register can be signed up. A business that already has a page is not signed up again: its page is claimed instead " +
          `(use ${FIND}). It saves nothing and sends nothing. ${PERSON_FINISHES}`,
        inputSchema: startInput,
        outputSchema: startOutput,
        annotations: annotations(START_TITLE, { readOnly: true, idempotent: true }),
      },
      async (args, ctx: ServerContext) => answer(await startSignup(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const checkSignupTool: ToolModule = {
  name: CHECK,
  title: CHECK_TITLE,
  summary: "Checks the sign-up details with the site's own rules, field by field. Saves and sends nothing.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      CHECK,
      {
        title: CHECK_TITLE,
        description:
          "Checks the details of a sign-up with VreauEstimare.ro's own rules and returns the errors field by field, as the site words them. It saves nothing and sends nothing. " +
          `Call it after ${START}, with the person's email address too, before ${SEND}, and again after fixing a field. ${FROM_THE_PERSON}`,
        inputSchema: checkInput,
        outputSchema: checkOutput,
        annotations: annotations(CHECK_TITLE, { readOnly: true, idempotent: true }),
      },
      async (args, ctx: ServerContext) => answer(await checkSignup(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const sendSignupTool: ToolModule = {
  name: SEND,
  title: SEND_TITLE,
  summary: "Sends the sign-up: VreauEstimare.ro emails the confirmation link to the address the person gave.",
  readOnly: false,
  register(server, deps) {
    server.registerTool(
      SEND,
      {
        title: SEND_TITLE,
        description:
          "Makes VreauEstimare.ro send one email with a confirmation link to the email address given. This is the one sign-up tool that causes an email. " +
          "Before calling it, show the person the details and the address and get their go-ahead to send. The email goes only to the address the person gave: never guess or invent one. " +
          `${FROM_THE_PERSON} Call ${CHECK} first. At most one email a day, and one sign-up in 30 days, are accepted for one business. ` +
          `Returns a status_ticket for ${STATUS}. ${PERSON_FINISHES}`,
        inputSchema: sendInput,
        outputSchema: sendOutput,
        annotations: annotations(SEND_TITLE, { readOnly: false, idempotent: false }),
      },
      async (args, ctx: ServerContext) => answer(await sendSignup(args, deps, callerOf(deps, ctx))),
    );
  },
};

export const signupStatusTool: ToolModule = {
  name: STATUS,
  title: STATUS_TITLE,
  summary: "Tells where a sent sign-up stands: waiting for the person's confirmation, waiting for approval, approved or not approved.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      STATUS,
      {
        title: STATUS_TITLE,
        description:
          `Returns where a sign-up stands, from the status_ticket that ${SEND} returned. After the person at the business confirmed in the browser, ` +
          "the state moves on from waiting_for_confirmation. It changes nothing.",
        inputSchema: statusInput,
        outputSchema: statusOutput,
        annotations: annotations(STATUS_TITLE, { readOnly: true, idempotent: true }),
      },
      async (args, ctx: ServerContext) => answer(await signupStatus(args, deps, callerOf(deps, ctx))),
    );
  },
};
