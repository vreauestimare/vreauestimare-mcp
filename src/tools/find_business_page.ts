/**
 * find_business_page (read-only): a business's page on VreauEstimare.ro by Romanian tax id or by name and town,
 * over GET /api/agent/firme. Results come back in the upstream's order, field by field, never reordered.
 */
import * as z from "zod";
import { CONTACT_EMAIL, UPSTREAM_BASE } from "../meta";
import { callUpstream } from "../upstream";
import { isInputError, parseInput, type Lookup } from "../validate";
import { annotations, callerOf, errorResult, okResult, type ToolDeps, type ToolError, type ToolModule } from "./types";

export const NAME = "find_business_page";
export const UPSTREAM_PATH = "/api/agent/firme";

export const inputSchema = z
  .object({
    tax_id: z
      .string()
      .max(40)
      .optional()
      .describe("Romanian tax id (CUI) of the business: digits only, with or without RO in front. Send it alone."),
    name: z.string().max(200).optional().describe("Business name, as registered. Send it together with town."),
    town: z.string().max(100).optional().describe("Town where the business is registered, for example Iași. Send it together with name."),
  })
  .strict();

const STATES = ["claimable", "has_account", "not_claimable_online", "inactive_in_register"] as const;

export const outputSchema = z.object({
  searched: z.union([
    z.object({ by: z.literal("tax_id"), tax_id: z.string() }),
    z.object({ by: z.literal("name"), name: z.string(), town: z.string() }),
  ]),
  results: z.array(
    z.object({
      name: z.string().describe("Business name as shown on the page."),
      trade_and_town: z.string().describe("Trade and town as shown on the page."),
      state: z
        .enum(STATES)
        .describe(
          "claimable: a person at the business can claim the page at claim_url. has_account: the page already has an account. " +
            "not_claimable_online: the page cannot be claimed online. inactive_in_register: the business is inactive or deregistered in the public register.",
        ),
      page_url: z.string().describe("Public page of the business."),
      claim_url: z.string().nullable().describe("Link a person at the business opens in a browser to claim the page; null when not claimable."),
    }),
  ),
  next_step: z.string().describe("What the person at the business does next, in English."),
  next_step_ro: z.string().describe("The same next step as worded by VreauEstimare.ro, in Romanian."),
  guide_url: z.string().describe("Guide for businesses, in Romanian."),
});

export type Output = z.infer<typeof outputSchema>;

const UPSTREAM_STATE: Record<string, Output["results"][number]["state"]> = {
  libera: "claimable",
  are_cont: "has_account",
  nu_se_preia_online: "not_claimable_online",
  inactiva_in_registru: "inactive_in_register",
};

/** The API's answer is small (at most ten results): anything larger is not its answer. */
export const MAX_UPSTREAM_BYTES = 256 * 1024;

/**
 * Only links on vreauestimare.ro over HTTPS are passed on, with no user name, password or port, and in the form the
 * URL parser gives back (never the raw string). Null: not such a link.
 */
export function siteLink(raw: string): string | null {
  try {
    const u = new URL(raw);
    const onSite = u.hostname === "vreauestimare.ro" || u.hostname.endsWith(".vreauestimare.ro");
    return u.protocol === "https:" && onSite && !u.username && !u.password && !u.port ? u.href : null;
  } catch {
    return null;
  }
}

export const siteUrl = z.string().max(500).transform((s, ctx) => {
  const href = siteLink(s);
  if (href) return href;
  ctx.addIssue({ code: "custom", message: "not a link on vreauestimare.ro" });
  return z.NEVER;
});

/** Text from the API (a business name is text its owner or a public register wrote): one line, capped, no control characters. */
export const plainText = (max: number) => z.string().max(max).transform((s) => s.replace(/\p{Cc}+/gu, " ").trim());

const upstreamOk = z.object({
  ok: z.literal(true),
  cautat: z.union([
    z.object({ dupa: z.literal("cui"), cui: plainText(20) }),
    z.object({ dupa: z.literal("nume"), nume: plainText(200), oras: plainText(100) }),
  ]),
  rezultate: z
    .array(
      z.object({
        nume: plainText(300),
        unde: plainText(300),
        stare: z.enum(["libera", "are_cont", "nu_se_preia_online", "inactiva_in_registru"]),
        pagina: siteUrl,
        revendica: siteUrl.nullable(),
      }),
    )
    .max(20),
  urmatorul_pas: plainText(1000),
  ghid: siteUrl,
});

const upstreamError = z.object({ ok: z.literal(false), cod: z.string(), eroare: z.string() });

/** The English next step, from the same states the upstream words its Romanian sentence from. */
export function nextStepEn(results: Output["results"], by: Lookup["by"]): string {
  if (results.some((r) => r.claim_url)) {
    return "A person at the business opens claim_url in a browser and shows there that the page belongs to the business, through the business's email, phone or website.";
  }
  if (results.some((r) => r.state === "has_account")) {
    return `The page already has an account. A person at the business signs in at ${UPSTREAM_BASE}/login with the business's email address.`;
  }
  if (results.length) {
    return `The page cannot be claimed online. A person at the business writes to ${CONTACT_EMAIL} from a business email address, or with a business document attached.`;
  }
  if (by === "tax_id") {
    return `No page was found for this tax id. Check the digits. If they are correct, a person at the business can add it at ${UPSTREAM_BASE}/inscriere.`;
  }
  return `No page was found. Check the spelling of the business name, or search by tax_id, which finds the business exactly. If it still does not appear, a person at the business can add it at ${UPSTREAM_BASE}/inscriere.`;
}

/** The upstream's success body as this tool's output, or null when it does not have the expected shape. */
export function mapSuccess(body: unknown): Output | null {
  const p = upstreamOk.safeParse(body);
  if (!p.success) return null;
  const u = p.data;
  const results = u.rezultate.map((r) => ({
    name: r.nume,
    trade_and_town: r.unde,
    state: UPSTREAM_STATE[r.stare]!,
    page_url: r.pagina,
    claim_url: r.revendica,
  }));
  const searched: Output["searched"] =
    u.cautat.dupa === "cui" ? { by: "tax_id", tax_id: u.cautat.cui } : { by: "name", name: u.cautat.nume, town: u.cautat.oras };
  return { searched, results, next_step: nextStepEn(results, searched.by), next_step_ro: u.urmatorul_pas, guide_url: u.ghid };
}

export const RETRY_LATER: ToolError = {
  code: "upstream_unavailable",
  message: "The VreauEstimare.ro search is not available right now.",
  next_action: "Try again in a few minutes with the same input.",
};

/** An upstream HTTP error as a tool error with a next action. */
export function mapError(status: number, body: unknown, retryAfterHeader: string | null): ToolError {
  const cod = upstreamError.safeParse(body).data?.cod;
  if (status === 429) {
    const n = Number.parseInt(retryAfterHeader ?? "", 10);
    const seconds = Number.isFinite(n) && n > 0 ? Math.min(n, 86_400) : 60;
    return {
      code: "rate_limited",
      message: "Too many searches from this address.",
      next_action: `Wait ${seconds} seconds, then call find_business_page again with the same input.`,
      retry_after_seconds: seconds,
    };
  }
  switch (cod) {
    case "oras_necunoscut":
      return {
        code: "unknown_town",
        message: "The town was not recognised.",
        next_action: "Check the spelling of the town, with Romanian diacritics if possible, or search by tax_id, which finds the business exactly.",
      };
    case "cui_invalid":
      return {
        code: "invalid_tax_id",
        message: "The tax id is not valid.",
        next_action: "Ask the person for the tax id exactly as it appears on the business's registration documents, or search by name and town.",
      };
    case "nume_invalid":
      return {
        code: "invalid_name",
        message: "The business name was refused: it needs at least three letters and cannot be a phone number or an email address.",
        next_action: "Call the tool again with the business name as registered, or search by tax_id.",
      };
    case "oras_invalid":
    case "lipseste_orasul":
      return {
        code: "invalid_town",
        message: "A search by name needs the name of one town.",
        next_action: "Call the tool again with name and the town where the business is registered, or search by tax_id.",
      };
    case "oprit":
      return {
        code: "search_switched_off",
        message: "The VreauEstimare.ro search for assistants is switched off at the moment.",
        next_action: "Try again later, or follow the guide at https://vreauestimare.ro/ghiduri/inscriere-firma/ in a browser.",
      };
  }
  if (status === 503 || status >= 500) return RETRY_LATER;
  return {
    code: "upstream_refused",
    message: `The VreauEstimare.ro search refused the request (HTTP ${status}).`,
    next_action: "Check the input against the tool's description and try once more; if it fails again, follow the guide at https://vreauestimare.ro/ghiduri/inscriere-firma/.",
  };
}

/** The response's JSON, or undefined when it is not JSON or is larger than the API's answers ever are. */
export async function readJson(res: Response): Promise<unknown> {
  try {
    if (Number(res.headers.get("Content-Length") ?? "0") > MAX_UPSTREAM_BYTES) {
      await res.body?.cancel();
      return undefined;
    }
    const reader = res.body?.getReader();
    if (!reader) return undefined;
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_UPSTREAM_BYTES) {
        await reader.cancel();
        return undefined;
      }
      chunks.push(value);
    }
    const all = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) {
      all.set(c, at);
      at += c.byteLength;
    }
    return JSON.parse(new TextDecoder().decode(all));
  } catch {
    return undefined;
  }
}

/** The whole tool call, without the MCP layer: validate, call upstream once, map. */
export async function findBusinessPage(
  args: z.infer<typeof inputSchema>,
  deps: ToolDeps,
  caller: { ip?: string; clientName?: string },
): Promise<{ ok: true; data: Output } | { ok: false; error: ToolError }> {
  const lookup = parseInput(args);
  if (isInputError(lookup)) return { ok: false, error: lookup };
  const params: Record<string, string> =
    lookup.by === "tax_id" ? { cui: lookup.tax_id } : { nume: lookup.name, oras: lookup.town };
  let res: Response;
  try {
    res = await callUpstream(deps.env, UPSTREAM_PATH, params, caller);
  } catch {
    return { ok: false, error: RETRY_LATER };
  }
  const body = await readJson(res);
  if (res.status !== 200) return { ok: false, error: mapError(res.status, body, res.headers.get("Retry-After")) };
  const data = mapSuccess(body);
  if (!data) {
    return {
      ok: false,
      error: { code: "upstream_unexpected", message: "The VreauEstimare.ro search answered in an unexpected format.", next_action: "Try again later." },
    };
  }
  return { ok: true, data };
}

export const findBusinessPageTool: ToolModule = {
  name: NAME,
  title: "Find a business page on VreauEstimare.ro",
  summary: "Finds a business's page by Romanian tax id (CUI) or by name and town, with its state and the claim link.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      NAME,
      {
        title: "Find a business page on VreauEstimare.ro",
        description:
          "Finds the page of a Romanian business on VreauEstimare.ro, a directory of home-service businesses, by its Romanian tax id (CUI) " +
          "or by its name and town. Returns the public page URL, the page's state and, when the page can be claimed, the link a person at " +
          "the business opens in a browser to claim it. Use it when someone at a Romanian business wants to find or claim that business's page. " +
          "Send either tax_id alone, or name together with town. Phone numbers and email addresses are not accepted as search keys.",
        inputSchema,
        outputSchema,
        annotations: annotations("Find a business page on VreauEstimare.ro", { readOnly: true, idempotent: true }),
      },
      async (args, ctx) => {
        const r = await findBusinessPage(args, deps, callerOf(deps, ctx));
        return r.ok ? okResult(r.data) : errorResult(r.error);
      },
    );
  },
};
