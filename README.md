# VreauEstimare pentru firme (VreauEstimare for businesses)

An open-source [Model Context Protocol](https://modelcontextprotocol.io) server that lets an AI assistant find a
Romanian business's page on [VreauEstimare.ro](https://vreauestimare.ro), a directory of home-service businesses
(builders, plumbers, electricians and similar trades), and get the link a person at the business opens in a browser
to claim that page.

Every business in the public Romanian business register can have a page on VreauEstimare.ro. This server is a thin,
stateless proxy over the site's own public HTTP API (`https://cont.vreauestimare.ro/api/agent`). It holds no secrets
and no database, which is why the code can be public.

- MCP endpoint (Streamable HTTP): `https://mcp.vreauestimare.ro/mcp`
- No account, no API key, no authentication.
- Romanian section: [Pe scurt, în română](#pe-scurt-în-română)

## What it does not do

- It does not create accounts, sign in, or hold any credentials.
- It stores nothing: no database, no cache, no logs of what is searched.
- It cannot claim a page. Claiming is finished by a person at the business, in a browser: they show that the page
  belongs to the business (through the business's email, phone or website) and accept the Terms. An assistant can
  only hand them the link.
- It does not search by phone number or email address, and it refuses those as search keys.
- It does not rank, reorder or promote results. Results come back in the order the site returns them.

## Tools

| Tool | Kind | What it does |
| --- | --- | --- |
| `find_business_page` | read-only | Finds a business's page by Romanian tax id (CUI), or by name and town. Returns the page URL, the page's state (`claimable`, `has_account`, `not_claimable_online`, `inactive_in_register`), the claim link when there is one, the next step in English and in Romanian, and the guide URL. |

Input: either `{ "tax_id": "RO9999999994" }`, or `{ "name": "Exemplu SRL", "town": "Iași" }`. Errors are returned as
tool errors with a `next_action` field that says what to do (for example, wait N seconds after a rate limit, or check
the spelling of the town).

More tools (starting a claim, sending the confirmation link, checking a badge) will be added as the site's API grows.
Each tool is one file in `src/tools/`.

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
      "server_description": "Find a Romanian business page on VreauEstimare.ro and its claim link.",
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

- **Sent to VreauEstimare.ro**: the search key (tax id, or name and town), and the name the MCP client says it has
  (its self-reported `clientInfo` name, cleaned to letters, digits, space, `.`, `_` and `-`, at most 40 characters).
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
API's per-address limit (20 searches an hour per address at the time of writing). Edit `wrangler.toml` to set your
own route, and remove the `[[ratelimits]]` block if you do not want this server's own per-address limit.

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
Grok și altele) găsește pagina unei firme pe VreauEstimare.ro după CUI sau după nume și oraș, și primește linkul pe
care omul de la firmă îl deschide în browser ca să revendice pagina.

- Nu cere cont, parolă sau cheie API și nu păstrează nimic: nici bază de date, nici jurnal al căutărilor.
- Nu poate revendica singur o pagină. Revendicarea o termină un om de la firmă, în browser: arată că pagina e a
  firmei, prin emailul, telefonul sau site-ul firmei, și acceptă Termenii.
- Nu caută după telefon sau adresă de email.
- Nu schimbă ordinea rezultatelor și nu promovează nimic.

Adresa serverului: `https://mcp.vreauestimare.ro/mcp`. Ghidul pentru firme:
[vreauestimare.ro/ghiduri/inscriere-firma/](https://vreauestimare.ro/ghiduri/inscriere-firma/).
Probleme de securitate: contact@vreauestimare.ro.
