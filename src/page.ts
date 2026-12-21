import { CONTACT_EMAIL, GLAMA_URL, GUIDE_URL, PRIVACY_URL, REPO_URL, SERVER_TITLE, SERVER_TITLE_EN, SERVER_VERSION, SITE_URL } from "./meta";
import { TOOLS } from "./tools";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

/** One sentence about the server, for search engines and link previews. */
export const PAGE_DESCRIPTION =
  "Open-source MCP server for VreauEstimare.ro. An AI assistant finds a Romanian business's page and takes its claim, or a new sign-up, up to the confirmation email. No account and no key.";

/** schema.org data of the page. `<` is escaped so the JSON can never close its script element. */
function structuredData(canonical: string): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: SERVER_TITLE,
    alternateName: SERVER_TITLE_EN,
    description: PAGE_DESCRIPTION,
    url: canonical,
    applicationCategory: "DeveloperApplication",
    operatingSystem: "Any",
    softwareVersion: SERVER_VERSION,
    isAccessibleForFree: true,
    sameAs: [REPO_URL],
    publisher: { "@type": "Organization", name: "VreauEstimare.ro", url: `${SITE_URL}/` },
  }).replace(/</g, "\\u003c");
}

/** The short human-readable home page. `canonical` is the page's own public address, when it has a fixed one. */
export function homePage(origin: string, canonical?: string): string {
  const endpoint = `${origin}/mcp`;
  const shared = canonical
    ? `
  <link rel="canonical" href="${esc(canonical)}">
  <meta property="og:type" content="website">
  <meta property="og:title" content="${esc(SERVER_TITLE)}">
  <meta property="og:description" content="${esc(PAGE_DESCRIPTION)}">
  <meta property="og:url" content="${esc(canonical)}">
  <script type="application/ld+json">${structuredData(canonical)}</script>`
    : "";
  const tools = TOOLS.map(
    (t) => `<li><code>${esc(t.name)}</code> (${t.readOnly ? "read-only" : "writes"}): ${esc(t.summary)}</li>`,
  ).join("\n      ");
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="allmcps-verification" content="allmcps-site-verification=vreauestimare-pentru-firme:02699920-464b-4dfb-80a7-64c6a30ca7d4">
  <title>${esc(SERVER_TITLE)}</title>
  <meta name="description" content="${esc(PAGE_DESCRIPTION)}">${shared}
  <style>
    :root { color-scheme: light dark; }
    body { font: 16px/1.55 system-ui, sans-serif; max-width: 42rem; margin: 2rem auto; padding: 0 16px; }
    code { font-size: 0.95em; overflow-wrap: anywhere; }
    h2 { margin-top: 2rem; font-size: 1.15rem; }
  </style>
</head>
<body>
  <h1>${esc(SERVER_TITLE)}</h1>
  <p>${esc(SERVER_TITLE_EN)}: an open-source MCP server that lets an AI assistant find a Romanian business's page on
  VreauEstimare.ro and take its claim up to the confirmation email, or sign up a business that has no page yet, for a
  person at that business. It needs no account and no key. It stores nothing.</p>
  <p>MCP endpoint (Streamable HTTP): <code>${esc(endpoint)}</code></p>
  <h2>Tools</h2>
  <ul>
      ${tools}
  </ul>
  <p>A claim or a sign-up is always finished by a person at the business, in a browser: they open the link from the
  confirmation email, read the Terms, pass the anti-robot check (a sign-up has one) and press the button. This server cannot do that step.</p>
  <h2 lang="ro">Pe scurt</h2>
  <p lang="ro">Server MCP open source prin care un asistent AI găsește pagina unei firme pe VreauEstimare.ro și duce
  revendicarea ei până la emailul de confirmare, sau înscrie o firmă care nu are încă pagină. Ultimul pas îl face omul de la firmă, în browser: deschide linkul din
  email, citește Termenii și apasă butonul. Nu cere cont și nu păstrează date.
  Ghidul pentru firme: <a href="${esc(GUIDE_URL)}">${esc(GUIDE_URL)}</a></p>
  <h2>Links</h2>
  <ul>
    <li>VreauEstimare.ro: <a href="${esc(SITE_URL + "/")}">${esc(SITE_URL + "/")}</a></li>
    <li>Source code: <a href="${esc(REPO_URL)}">${esc(REPO_URL)}</a></li>
    <li>Guide for businesses (Romanian): <a href="${esc(GUIDE_URL)}">${esc(GUIDE_URL)}</a></li>
    <li>Listing on Glama: <a href="${esc(GLAMA_URL)}">${esc(GLAMA_URL)}</a></li>
    <li>Privacy policy of the site (Romanian): <a href="${esc(PRIVACY_URL)}">${esc(PRIVACY_URL)}</a></li>
    <li>Security contact: <a href="mailto:${esc(CONTACT_EMAIL)}">${esc(CONTACT_EMAIL)}</a></li>
  </ul>
</body>
</html>
`;
}

export const ROBOTS_TXT = "User-agent: *\nDisallow: /mcp\nAllow: /\n";
