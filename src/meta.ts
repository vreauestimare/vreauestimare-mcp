/** Public facts about this server, used by the MCP handshake, the home page and the tool texts. */

export const SERVER_NAME = "vreauestimare-pentru-firme";
export const SERVER_TITLE = "VreauEstimare pentru firme";
export const SERVER_TITLE_EN = "VreauEstimare for businesses";
export const SERVER_VERSION = "0.3.4";

/** The public HTTP API this server forwards to. */
export const UPSTREAM_BASE = "https://cont.vreauestimare.ro";

/** The official deployment's own origin. A self-hosted copy sets PUBLIC_ORIGIN in wrangler.toml instead. */
export const PUBLIC_ORIGIN = "https://mcp.vreauestimare.ro";

export const SITE_URL = "https://vreauestimare.ro";
/** Where the official deployment's home page lives: on the site's own domain, served by this Worker through a route. */
export const HOME_URL = "https://vreauestimare.ro/mcp/";
/** Official deployment only: the public ownership proof the directory mcptry.com reads on the site's domain. */
export const MCPTRY_PROOF_PATH = "/.well-known/mcptry-verify.txt";
export const MCPTRY_PROOF = "mcptry-verify=361LEgBHWcwDsdfY7W97HES2YrU41g6p";
/** Official deployment only: the public domain proof the ChatGPT plugin directory reads on the server's own address. */
export const OPENAI_APPS_CHALLENGE_PATH = "/.well-known/openai-apps-challenge";
export const OPENAI_APPS_CHALLENGE = "Dby-Peh_Z3FTPZp6c5zABJIBYPDCyoCnYOVKmz75n54";
export const GUIDE_URL = "https://vreauestimare.ro/ghiduri/inscriere-firma/";
export const PRIVACY_URL = "https://vreauestimare.ro/politica-confidentialitate/#asistenti-ai";
/** Where the server is listed: the official MCP Registry entry, as Glama shows it. */
export const GLAMA_URL = "https://glama.ai/mcp/connectors/ro.vreauestimare/pentru-firme";
export const REPO_URL = "https://github.com/vreauestimare/vreauestimare-mcp";
export const CONTACT_EMAIL = "contact@vreauestimare.ro";

const INSTRUCTIONS_WITHOUT_PLANS =
  "Tools for a person at a Romanian business to find the business's page on VreauEstimare.ro and to claim it: find the page, " +
  "start the claim, then prove the page belongs to the business through the business's own email address or website. " +
  "A business with no page yet is signed up instead: start with its tax id, collect its details from the person, check them, " +
  "and send the sign-up, which makes the site email a confirmation link to the address the person gave. " +
  "Act only for a person at that business, with the details that person gives: never invent a phone number, an address or an email address (ask the person for what is missing), " +
  "choose a town or a field of activity only when it matches what the person said, and get the person's go-ahead before any email is sent. The claim or the sign-up is always finished by that person " +
  "in a browser: they open the emailed link, read the Terms and press the button. No tool does that step.";

export const SERVER_INSTRUCTIONS =
  INSTRUCTIONS_WITHOUT_PLANS + " Claiming and keeping a page is free. Speak of plans or prices only when the person asks, with get_business_page_plans.";

/**
 * The same server without get_business_page_plans and without a word about plans or prices, at its own address.
 * For a directory whose rules do not let a listed server show plans (the ChatGPT plugin directory).
 */
export const CORE_MCP_PATH = "/mcp/core";
export const CORE_SERVER_INSTRUCTIONS = INSTRUCTIONS_WITHOUT_PLANS;
