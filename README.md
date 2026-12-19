# VreauEstimare pentru firme (VreauEstimare for businesses)

An open-source [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant find a
Romanian business's page on [VreauEstimare.ro](https://vreauestimare.ro), a directory of home-service businesses
(builders, plumbers, electricians and similar trades), and take the claim of that page up to the confirmation email,
for a person at that business. The last step is always that person's, in a browser.

Every business in the public Romanian business register can have a page on VreauEstimare.ro. This server is a thin,
stateless proxy over the site's own public HTTP API (`https://cont.vreauestimare.ro/api/agent`). It holds no secrets
and no database, which is why the code can be public.

- MCP endpoint (Streamable HTTP): `https://mcp.vreauestimare.ro/mcp`
- No account, no API key, no authentication.
- Romanian section: [Pe scurt, în română](#pe-scurt-în-română)

## What it does not do

- It does not create accounts, sign in, or hold any credentials.
- It stores nothing: no database, no cache, no logs of what is searched or sent.
- It cannot finish a claim. Claiming is finished by a person at the business, in a browser: they open the link from
  the confirmation email, read the Terms and press the button. No tool accepts the Terms or opens that link.
- It cannot send an email to an address of the assistant's choosing. The confirmation link goes only to the business's
  own email address as it appears on its page, or to an address on the domain of the business's website; after a badge
  was found on the business's own website, the sign-in link goes to the address the person gives. The email is sent by
  VreauEstimare.ro, with its own text.
- It does not search by phone number or email address, and it refuses those as search keys.
- It does not rank, reorder or promote results. Results come back in the order the site returns them.
- It does not sell. Claiming and keeping a page is free. The plans and the price are told only by
  `get_business_page_plans`, when the person asks; a plan is chosen only by a person, in the business's account.

## Tools

| Tool | Kind | What it does |
| --- | --- | --- |
| `find_business_page` | read-only | Finds a business's page by Romanian tax id (CUI), or by name and town. Returns the page URL, the page's state (`claimable`, `has_account`, `not_claimable_online`, `inactive_in_register`), the claim link when there is one, the next step in English and in Romanian, and the guide URL. |

| `start_business_page_claim` | read-only | Takes the `claim_url` of a result. Returns the page's state, the ways the business can prove the page is its own (`business_email`, `domain_email`, `website_badge`, and `whatsapp` or `business_document`, which only a person can do in a browser) and a ticket, valid 7 days, for the next tools. Sends nothing. |
| `send_claim_email` | writes | Makes VreauEstimare.ro send one email with the confirmation link. Without a badge proof, only to the business's own address as on its page, or to an address on the domain of the business's website; any other address is refused and nothing is sent. With a badge proof, the sign-in link goes to the address the person gives. |
| `verify_website_badge` | read-only | Checks that the HTML snippet from the claim's start is on a page of the business's own website. VreauEstimare.ro reads that page once. Returns a proof, valid one hour, for `send_claim_email`. |
| `get_claim_status` | read-only | Returns the state of the page a ticket was issued for (`has_account` once the person finished the claim). |
| `get_business_page_plans` | read-only | For when the person asks: what a free page has, what the paid plan adds, and the paid plan's monthly price now, as the site words them. The other tools never mention a plan or a price, and no tool chooses or pays for one. |

`find_business_page` input: either `{ "tax_id": "RO9999999994" }`, or `{ "name": "Exemplu SRL", "town": "Iași" }`.
Errors are returned as tool errors with a `next_action` field that says what to do (for example, wait N seconds after
a rate limit, or check the spelling of the town).

A claim, end to end:

1. `find_business_page` finds the page and its `claim_url`.
2. `start_business_page_claim` returns the ways and a ticket.
3. Either `send_claim_email` with the business's own email address, or the snippet goes on the business's website,
   then `verify_website_badge`, then `send_claim_email` with the proof.
4. The person at the business opens the link from the email in a browser, reads the Terms and presses the button.
   This step has no tool.

The ticket and the badge proof are opaque signed values from the site's API. The server keeps nothing between calls:
the assistant passes them back. The find tool is `src/tools/find_business_page.ts`; the claim tools are
`src/tools/claim.ts`; the plans tool is `src/tools/plans.ts`.

## Connect

### Claude (claude.ai and the desktop app)

Add a custom connector by URL: open **Customize > Connectors**, add a custom connector, and enter
`https://mcp.vreauestimare.ro/mcp`. No sign-in is asked. See
[Add a connector that isn't in the directory](https://claude.com/docs/connectors/custom/add-unlisted).

### Claude Code

```bash
claude mcp add --transport http vreauestimare https://mcp.vreauestimare.ro/mcp
```

This repository is also a Claude Code plugin (`.claude-plugin/plugin.json`, `.mcp.json` and a skill in
`skills/claim-business-page/`).

### Gemini CLI

```bash
gemini mcp add --transport http vreauestimare https://mcp.vreauestimare.ro/mcp
```

or install the repository as an extension (it ships `gemini-extension.json`):

```bash
gemini extensions install <repository URL>
```

### OpenAI API (Responses API)

```json
{
  "tools": [
    {
      "type": "mcp",
      "server_label": "vreauestimare",
      "server_description": "Find a Romanian business page on VreauEstimare.ro and claim it for a person at that business.",
      "server_url": "https://mcp.vreauestimare.ro/mcp"
    }
  ]
}
```

### Grok and other clients

Any client that supports remote MCP servers over Streamable HTTP can use `https://mcp.vreauestimare.ro/mcp` with no
authentication. Check your client's documentation for where to enter a remote MCP server URL.

## Protocol support

The server is built on the official [MCP TypeScript SDK](https://github.com/modelcontextprotocol/typescript-sdk)
(`@modelcontextprotocol/server` 2.6.0) and serves both protocol eras on the same endpoint:

- **2026-07-28** (current): stateless, no `initialize`, per-request metadata, `server/discover`, and the
  `Mcp-Method` / `Mcp-Name` headers checked against the body.
- **2025-11-25 and earlier**: clients that open with `initialize` are served statelessly; no session id is issued.

`GET` and `DELETE` on `/mcp` answer `405`. Requests without an `Origin` header are accepted; a browser request from
any origin other than this server's own public origin is refused with `403`. One JSON-RPC message per HTTP request, at
most 16 KiB: a batch (a JSON array) is refused with `400`. There are no subscriptions: `subscriptions/listen` answers
method not found.

## Data handled

- **Sent to VreauEstimare.ro**: the search key (tax id, or name and town); for a claim, the claim link, the ticket,
  the email address the confirmation link should go to and the address of the page on the business's website; and the
  name the MCP client says it has (its self-reported `clientInfo` name, cleaned to letters, digits, space, `.`, `_`
  and `-`, at most 40 characters).
  The site applies its per-address rate limit to the address Cloudflare reports for the request. When the optional
  service binding and key are configured (see `wrangler.toml`), the client's IP address is also sent explicitly, in the
  `X-Agent-Client-IP` header, so the limit applies to each client rather than to this server.
- **Logged by this server**: nothing about the request. Workers Logs are switched off in `wrangler.toml`, and the code
  writes no request content to the console.
- **Cookies**: none.

See [PRIVACY.md](PRIVACY.md).

## Self-hosting

Requirements: Node.js 22 or later and a Cloudflare account.

```bash
npm install
npm test
npm run typecheck
npx wrangler deploy
```

A self-hosted copy needs no secret: it calls the public API with a plain `fetch()`. All users of one copy share the
API's per-address limits (20 searches, 20 claim starts and 5 emails an hour per address at the time of writing). Edit `wrangler.toml` to set your
own route, remove the `[[services]]` block (it binds the official deployment to the API's Worker), and remove the
`[[ratelimits]]` block if you do not want this server's own per-address limit.

To run it locally: `npm run dev`, then point a client at `http://127.0.0.1:8787/mcp`. `scripts/smoke.mjs` connects
with the official SDK client in either era:

```bash
node scripts/smoke.mjs http://127.0.0.1:8787/mcp modern '{"tax_id":"RO9999999994"}'
node scripts/smoke.mjs http://127.0.0.1:8787/mcp legacy
```

## Security

Report vulnerabilities to contact@vreauestimare.ro. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

## Pe scurt, în română

**VreauEstimare pentru firme** este un server MCP open source prin care un asistent AI (Claude, ChatGPT, Gemini,
Grok și altele) găsește pagina unei firme pe VreauEstimare.ro după CUI sau după nume și oraș și duce revendicarea
ei până la emailul de confirmare, pentru omul de la firmă.

- Nu cere cont, parolă sau cheie API și nu păstrează nimic: nici bază de date, nici jurnal al căutărilor.
- Nu poate termina singur o revendicare. Ultimul pas îl face omul de la firmă, în browser: deschide linkul din
  emailul de confirmare, citește Termenii și apasă butonul.
- Nu poate trimite emailul la o adresă aleasă de asistent: linkul de confirmare pleacă doar la adresa firmei din
  pagina ei sau la o adresă pe domeniul site-ului firmei.
- Nu caută după telefon sau adresă de email.
- Nu schimbă ordinea rezultatelor și nu promovează nimic.

Adresa serverului: `https://mcp.vreauestimare.ro/mcp`. Ghidul pentru firme:
[vreauestimare.ro/ghiduri/inscriere-firma/](https://vreauestimare.ro/ghiduri/inscriere-firma/).
Probleme de securitate: contact@vreauestimare.ro.
