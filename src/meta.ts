/** Public facts about this server, used by the MCP handshake, the home page and the tool texts. */

export const SERVER_NAME = "vreauestimare-pentru-firme";
export const SERVER_TITLE = "VreauEstimare pentru firme";
export const SERVER_TITLE_EN = "VreauEstimare for businesses";
export const SERVER_VERSION = "0.1.0";

/** The public HTTP API this server forwards to. */
export const UPSTREAM_BASE = "https://cont.vreauestimare.ro";

/** The official deployment's own origin. A self-hosted copy sets PUBLIC_ORIGIN in wrangler.toml instead. */
export const PUBLIC_ORIGIN = "https://mcp.vreauestimare.ro";

export const SITE_URL = "https://vreauestimare.ro";
export const GUIDE_URL = "https://vreauestimare.ro/ghiduri/inscriere-firma/";
export const REPO_URL = "https://github.com/Gaiafeel/vreauestimare-mcp";
export const CONTACT_EMAIL = "contact@vreauestimare.ro";

export const SERVER_INSTRUCTIONS =
  "Tools for a person at a Romanian business to find the business's page on VreauEstimare.ro and to get the link " +
  "that person opens in a browser to claim it. The claim itself is completed by that person in the browser.";
