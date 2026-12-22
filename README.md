# VreauEstimare pentru firme (VreauEstimare for businesses)

[![VreauEstimare pentru firme MCP connector](https://glama.ai/mcp/connectors/ro.vreauestimare/pentru-firme/badges/score.svg)](https://glama.ai/mcp/connectors/ro.vreauestimare/pentru-firme)

An open-source [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant find a
Romanian business's page on [VreauEstimare.ro](https://vreauestimare.ro), a directory of home-service businesses
(builders, plumbers, electricians and similar trades), and take the claim of that page up to the confirmation email,
for a person at that business. A business that has no page yet can be signed up the same way, from its tax id, up to
the confirmation email. The last step is always that person's, in a browser.

Every business in the public Romanian business register can have a page on VreauEstimare.ro. This server is a thin,
stateless proxy over the site's own public HTTP API (`https://cont.vreauestimare.ro/api/agent`). It holds no secrets
and no database, which is why the code can be public.

- MCP endpoint (Streamable HTTP): `https://mcp.vreauestimare.ro/mcp`
- The same endpoint without `get_business_page_plans`: `https://mcp.vreauestimare.ro/mcp/core`. It is for a
  directory whose rules do not let a listed server show plans or prices.
- Home page: https://vreauestimare.ro/mcp/
- No account, no API key, no authentication.
- Romanian section: [Pe scurt, în română](#pe-scurt-în-română)

## What it does not do

- It does not create accounts, sign in, or hold any credentials.
- It stores nothing: no database, no cache, no logs of what is searched or sent.
- It cannot finish a claim or a sign-up. Both are finished by a person at the business, in a browser: they open the
  link from the confirmation email, read and accept the Terms, pass the anti-robot check of the page (a sign-up has
  one) and press the button. No tool accepts the Terms, passes that check, or opens or uses that link. The tools stop at
  "the confirmation email was sent" and "what is the state".
- For a claim, it cannot send an email to an address of the assistant's choosing: the site restricts the confirmation
  link to the business's own email address as it appears on its page, or to an address on the domain of the business's
  website; after a badge was found on the business's own website, the sign-in link goes to the address the person
  gives. For a sign-up, the site has no address to compare with, so the guarantee is weaker: `send_signup_email` only
  checks that the address is a whole address. Its description says that it is used only after the person agreed to the
  sending and that the email goes only to the address the person gave, the server instructions tell the assistant to
  get the person's go-ahead before any email, and the tool is marked as one that changes something, so a client can ask
  the person first. The site limits the emails to one a day for a
  business and two a day for an address. The email is sent by VreauEstimare.ro, with its own text.
- It does not make up data about a business. The sign-up tools say that a phone number, an address or an email
  address the person did not give is not valid input, and the server instructions tell the assistant never to invent
  them.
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
| `get_business_page_plans` | read-only | For when the person asks: what a free page has, what the paid plan adds, and the paid plan's monthly price now, as the site words them. The other tools never mention a plan or a price, and no tool chooses or pays for one. The paid plan's row also carries the site's own sentence about VAT (`vat_note_ro`). |
| `list_signup_options` | read-only | The towns and the fields of activity a new business can choose (each with a slug), and the required and optional fields of a sign-up. |
| `start_business_signup` | read-only | Takes the business's tax id (CUI). VreauEstimare.ro looks it up in the public register and returns the official name and town, the fields to collect and a ticket, valid 24 hours. Only an active business can be signed up; one that already has a page is pointed to the claim tools. Saves nothing and sends nothing. |
| `check_business_signup` | read-only | Checks the details with the site's own rules and returns the errors field by field, as the site words them. Saves nothing and sends nothing. |
| `send_signup_email` | writes | Makes VreauEstimare.ro send one email with the confirmation link to the address the person gave. The only sign-up tool that causes an email. Returns the masked address, how long the link works and a status ticket. |
| `get_signup_status` | read-only | Where a sent sign-up stands: `waiting_for_confirmation`, `waiting_for_approval`, `approved` or `not_approved` (`not_sent` when nothing was sent). Takes the status ticket from `send_signup_email`. |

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

A sign-up of a business with no page yet, end to end, in five steps:

1. `list_signup_options` gives the towns, the fields of activity and the fields to collect.
2. `start_business_signup` with the business's tax id returns its official name and town from the public register and
   a ticket. A business that already has a page is refused with a pointer to the claim tools above.
3. The assistant asks the person for the details (never inventing a phone number, an address or an email address) and
   calls `check_business_signup` with the details and the person's email address until the site's checks pass (the
   site checks the address too, only when it is part of the call).
4. With the person's go-ahead, `send_signup_email` makes VreauEstimare.ro email the confirmation link to the address
   the person gave, and returns a status ticket.
5. The person at the business opens the link in a browser, reads and accepts the Terms, passes the anti-robot check and
   presses the button. This step has no tool. `get_signup_status` follows the sign-up from then on.

The tickets and the badge proof are opaque signed values from the site's API. The server keeps nothing between calls:
the assistant passes them back, and a ticket is never logged or put in an error message. The find tool is
`src/tools/find_business_page.ts`; the claim tools are `src/tools/claim.ts`; the sign-up tools are
`src/tools/signup.ts`; the plans tool is `src/tools/plans.ts`.

Every tool states its annotations (`title`, `readOnlyHint`, `destructiveHint`, `idempotentHint`, `openWorldHint`).
All of them are open-world (they reach VreauEstimare.ro) and none deletes or overwrites anything. Only `send_claim_email` and
`send_signup_email` are not read-only, because each makes the site send an email; neither is idempotent, and both state
`destructiveHint: true`, since an email cannot be taken back and a client should ask the person first.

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
`skills/claim-business-page/` and `skills/sign-up-business/`).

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
      "server_description": "Find a Romanian business page on VreauEstimare.ro and claim it, or sign up a business that has no page yet, for a person at that business.",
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
  the email address the confirmation link should go to and the address of the page on the business's website; for a
  sign-up, the tax id and, as the person gives them, the business's name, legal form, town, field of activity,
  address, phone number, website and descriptions, the ticket and the person's email address; and the
  name the MCP client says it has (its self-reported `clientInfo` name, cleaned to letters, digits, space, `.`, `_`
  and `-`, at most 40 characters).
  The site applies its per-address rate limit to the address Cloudflare reports for the request. When the optional
  service binding and key are configured (see `wrangler.toml`), the client's IP address is also sent explicitly, in the
  `X-Agent-Client-IP` header, so the limit applies to each client rather than to this server.
- **Logged by this server**: nothing about the request. Workers Logs are switched off in `wrangler.toml`, and the code
  writes no request content to the console.
- **Cookies**: none.

See [PRIVACY.md](PRIVACY.md) and the site's privacy policy, https://vreauestimare.ro/politica-confidentialitate/#asistenti-ai (in Romanian).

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
with the official SDK client in either era. It lists the tools and, when arguments are given, calls `find_business_page`;
it also calls `list_signup_options`, which is read-only. It never starts a sign-up and never sends an email.

```bash
node scripts/smoke.mjs http://127.0.0.1:8787/mcp modern '{"tax_id":"RO9999999994"}'
node scripts/smoke.mjs http://127.0.0.1:8787/mcp legacy
```

To run it as a local process over stdio, for a client that starts its servers itself:

```bash
npm install
npm run build:stdio
node dist/stdio.js
```

The stdio entry runs in the same public mode: it needs no secret, and the API's per-address limits apply to your own
address.

## Security

Report vulnerabilities to contact@vreauestimare.ro. See [SECURITY.md](SECURITY.md).

## License

MIT. See [LICENSE](LICENSE).

## Pe scurt, în română

**VreauEstimare pentru firme** este un server MCP open source prin care un asistent AI (Claude, ChatGPT, Gemini,
Grok și altele) găsește pagina unei firme pe VreauEstimare.ro după CUI sau după nume și oraș și duce revendicarea
ei până la emailul de confirmare, pentru omul de la firmă. O firmă care nu are încă pagină se înscrie la fel, după
CUI, tot până la emailul de confirmare.

- Nu cere cont, parolă sau cheie API și nu păstrează nimic: nici bază de date, nici jurnal al căutărilor.
- Nu poate termina singur o revendicare sau o înscriere. Ultimul pas îl face omul de la firmă, în browser: deschide
  linkul din emailul de confirmare, citește și acceptă Termenii, trece verificarea anti-robot (la înscriere) și apasă
  butonul.
- La revendicare, nu poate trimite emailul la o adresă aleasă de asistent: linkul de confirmare pleacă doar la adresa
  firmei din pagina ei sau la o adresă pe domeniul site-ului firmei. La înscriere, site-ul nu are cu ce compara adresa:
  descrierea uneltei îi cere asistentului să trimită doar la adresa dată de omul de la firmă, după acordul lui, iar
  site-ul limitează emailurile la unul pe zi pentru o firmă și două pe zi pentru o adresă.
- Nu inventează date despre firmă: telefonul, adresa și emailul vin de la om, iar emailul pleacă abia după ce omul
  și-a dat acordul.
- Nu caută după telefon sau adresă de email.
- Nu schimbă ordinea rezultatelor și nu promovează nimic.

Adresa serverului: `https://mcp.vreauestimare.ro/mcp`. Ghidul pentru firme:
[vreauestimare.ro/ghiduri/inscriere-firma/](https://vreauestimare.ro/ghiduri/inscriere-firma/).
Probleme de securitate: contact@vreauestimare.ro.
