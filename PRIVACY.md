# Privacy

**DRAFT: the site's own privacy policy is the authority.** This page describes only what this MCP server
processes. VreauEstimare.ro's privacy policy governs the data the site itself handles.

## What the server receives

Each MCP request: the JSON-RPC message (for `find_business_page`, the tax id, or the business name and town; for the
claim tools, the claim link, the ticket, the email address the link should go to, and the address of the page on the
business's website), the HTTP headers the client sends, and the client's IP address as Cloudflare reports it.

## What it sends on

To the VreauEstimare.ro API (`https://cont.vreauestimare.ro/api/agent/...`), once per tool call:

- for `find_business_page`, the search key: the tax id, or the name and town;
- for the claim tools, what the step needs: the claim link, the ticket, the email address, the page address. The site
  uses the email address to send the one confirmation email that was asked for, and records in the page's history that
  a link was sent, with the address masked and the client's declared name;
- the client's self-reported name (`clientInfo.name`), cleaned to at most 40 characters, in the `X-Agent-Client`
  header. It is a declared name, not an identity;
- only when the optional service binding and key are configured (see `wrangler.toml`), the client's IP address, in
  the `X-Agent-Client-IP` header, so the API can apply its per-address rate limit to each client. Without them the
  server does not send it; Cloudflare may still report the client's address to the API for requests between Workers
  of the same zone.

Nothing else from the conversation is sent: each tool takes only the fields it needs.

## What it keeps

Nothing. The server has no database, no cache and no session. It does not log requests or their content, and Workers
Logs are switched off for the official deployment. Cloudflare, which runs the server, processes requests under its own
terms. The optional per-address rate limit counts requests per IP address for 60 seconds at Cloudflare and stores no
request content.

## Cookies

None.

## Contact

contact@vreauestimare.ro
