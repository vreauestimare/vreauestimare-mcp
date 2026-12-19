/**
 * get_business_page_plans (read-only): what a free page on VreauEstimare.ro has, what the paid plan adds and its
 * monthly price now, over GET /api/agent/planuri. For when the person at the business asks: the other tools never
 * mention a plan or a price, and an assistant should not bring them up by itself.
 *
 * Nothing is written here: the rows and the price are the site's own, passed on as it words them (in Romanian).
 */
import * as z from "zod";
import type { ServerContext } from "@modelcontextprotocol/server";
import { GUIDE_URL } from "../meta";
import { callUpstream, type Caller } from "../upstream";
import { plainText, readJson, siteUrl } from "./find_business_page";
import { annotations, callerOf, errorResult, okResult, type ToolDeps, type ToolError, type ToolModule } from "./types";

export const NAME = "get_business_page_plans";
export const UPSTREAM_PATH = "/api/agent/planuri";

export const inputSchema = z.object({}).strict();

export const outputSchema = z.object({
  plans: z.array(
    z.object({
      code: z.string().describe("free or verified."),
      name: z.string(),
      free: z.boolean(),
      monthly_price: z
        .object({ amount: z.number(), currency: z.enum(["RON", "EUR"]) })
        .nullable()
        .describe("The monthly price now; null for the free plan, and when the site could not read the price."),
      price_note_ro: z.string().nullable().describe("When there is no price: where the person sees the exact one, as worded by the site."),
      vat_note_ro: z.string().nullable().describe("About VAT, as worded by the site: that the price is final and no VAT is added. Null when the site gives none."),
      includes_ro: z.array(z.string()).describe("What the plan gives, as worded by VreauEstimare.ro, in Romanian. For the paid plan: what it adds to the free one."),
    }),
  ),
  how_to_choose: z.string().describe("Where the person at the business chooses a plan, in English."),
  how_to_choose_ro: z.string().describe("The same, as worded by VreauEstimare.ro, in Romanian."),
  terms_url: z.string().describe("The Terms section about the plans, in Romanian."),
});
export type Output = z.infer<typeof outputSchema>;

const rows = z.array(plainText(200)).max(20);
const upstreamOk = z.object({
  ok: z.literal(true),
  planuri: z
    .array(
      z.object({
        cod: plainText(40),
        nume: plainText(60),
        gratuit: z.boolean(),
        pret_lunar: z.object({ suma: z.number().positive().max(1_000_000), moneda: z.enum(["lei", "€"]) }).nullable(),
        pret_nota: plainText(300).optional(),
        tva: plainText(200).optional(),
        include: rows.optional(),
        include_in_plus: rows.optional(),
      }),
    )
    .max(10),
  cum_se_alege: plainText(500),
  termeni: siteUrl,
});

const CODE_EN: Record<string, string> = { gratuit: "free", verified: "verified" };

export function mapPlans(body: unknown): Output | null {
  const p = upstreamOk.safeParse(body);
  if (!p.success) return null;
  const u = p.data;
  return {
    plans: u.planuri.map((x) => ({
      code: CODE_EN[x.cod] ?? x.cod,
      name: x.nume,
      free: x.gratuit,
      monthly_price: x.pret_lunar ? { amount: x.pret_lunar.suma, currency: x.pret_lunar.moneda === "lei" ? ("RON" as const) : ("EUR" as const) } : null,
      price_note_ro: x.pret_nota ?? null,
      vat_note_ro: x.tva ?? null,
      includes_ro: x.include ?? x.include_in_plus ?? [],
    })),
    how_to_choose: "A person at the business chooses the plan in the business's account on VreauEstimare.ro and pays there by card. No tool chooses or pays for a plan.",
    how_to_choose_ro: u.cum_se_alege,
    terms_url: u.termeni,
  };
}

const UNAVAILABLE: ToolError = {
  code: "upstream_unavailable",
  message: "The plans are not available right now.",
  next_action: "Try again in a few minutes.",
};

export async function getPlans(deps: ToolDeps, caller: Caller): Promise<{ ok: true; data: Output } | { ok: false; error: ToolError }> {
  let res: Response;
  try {
    res = await callUpstream(deps.env, UPSTREAM_PATH, {}, caller);
  } catch {
    return { ok: false, error: UNAVAILABLE };
  }
  const body = await readJson(res);
  if (res.status === 429) {
    const n = Number.parseInt(res.headers.get("Retry-After") ?? "", 10);
    const seconds = Number.isFinite(n) && n > 0 ? Math.min(n, 86_400) : 60;
    return { ok: false, error: { code: "rate_limited", message: "Too many requests from this address.", next_action: `Wait ${seconds} seconds, then call the tool again.`, retry_after_seconds: seconds } };
  }
  if (res.status === 404) {
    return { ok: false, error: { code: "plans_switched_off", message: "The plans are not available through assistants at the moment.", next_action: `The person at the business sees them in the business's account, or in the guide at ${GUIDE_URL}.` } };
  }
  if (res.status !== 200) return { ok: false, error: UNAVAILABLE };
  const data = mapPlans(body);
  return data ? { ok: true, data } : { ok: false, error: { code: "upstream_unexpected", message: "VreauEstimare.ro answered in an unexpected format.", next_action: "Try again later." } };
}

export const plansTool: ToolModule = {
  name: NAME,
  title: "See the plans of a business page",
  summary: "Tells what a free page has, what the paid plan adds and its monthly price now. For when the person asks.",
  readOnly: true,
  register(server, deps) {
    server.registerTool(
      NAME,
      {
        title: "See the plans of a business page",
        description:
          "Returns the plans of a business page on VreauEstimare.ro: what the free page has, what the paid plan adds, and the paid plan's monthly price now. " +
          "Use it only when the person at the business asks about plans, prices or what is free. Do not bring plans up yourself, and do not recommend one: " +
          "pass on what the site says. A page is claimed and kept for free; a plan is chosen only by a person, in the business's account.",
        inputSchema,
        outputSchema,
        annotations: annotations("See the plans of a business page", { readOnly: true, idempotent: true }),
      },
      async (_args, ctx: ServerContext) => {
        const r = await getPlans(deps, callerOf(deps, ctx));
        return r.ok ? okResult(r.data) : errorResult(r.error);
      },
    );
  },
};
