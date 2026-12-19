# Privacy

This page describes only what this MCP server processes. The data the site itself handles is governed by
VreauEstimare.ro's privacy policy, which has a paragraph about sign-up and claim through an AI assistant:
https://vreauestimare.ro/politica-confidentialitate/#asistenti-ai (in Romanian).

## What the server receives

Each MCP request: the JSON-RPC message (for `find_business_page`, the tax id, or the business name and town; for the
claim tools, the claim link, the ticket, the email address the link should go to, and the address of the page on the
business's website; for the sign-up tools, the business's tax id, the details of the business that the person gave,
the tickets and the person's email address), the HTTP headers the client sends, and the client's IP address as
Cloudflare reports it.

## What it sends on

To the VreauEstimare.ro API (`https://cont.vreauestimare.ro/api/agent/...`), once per tool call:

- for `find_business_page`, the search key: the tax id, or the name and town;
- for the claim tools, what the step needs: the claim link, the ticket, the email address, the page address. The site
  uses the email address to send the one confirmation email that was asked for, and records in the page's history that
  a link was sent, with the address masked and the client's declared name;
- for the sign-up tools, the data the sign-up needs, as the person at the business gave it to the assistant:
  - the business's tax id (`start_business_signup`), from which the site reads the official name and town in the public
    register;
  - the business's name, legal form, town and field of activity, address, phone number, whether clients can write on
    WhatsApp at that number, website, and a short and an optional long description (`check_business_signup` and
    `send_signup_email`);
  - the email address of the person at the business (`send_signup_email`, and `check_business_signup` when it is
    given). The site sends the one confirmation email to that address and nowhere else;
  - the ticket from the start, and later the status ticket (`get_signup_status`). They are signed values issued by the
    site and are treated as secrets: the server never logs them or puts them in an error message.

  `check_business_signup` makes the site check the details and saves nothing. `send_signup_email` makes the site save
  the sign-up as a draft and send the email; the site keeps that data under its own privacy policy and, because the
  sign-up is not yet confirmed, does not publish anything until the person confirms it in a browser;
- the client's self-reported name (`clientInfo.name`), cleaned to at most 40 characters, in the `X-Agent-Client`
  header. It is a declared name, not an identity;
- only when the optional service binding and key are configured (see `wrangler.toml`), the client's IP address, in
  the `X-Agent-Client-IP` header, so the API can apply its per-address rate limit to each client. Without them the
  server does not send it; Cloudflare may still report the client's address to the API for requests between Workers
  of the same zone.

Nothing else from the conversation is sent: each tool takes only the fields it needs.

## What it keeps

Nothing. The server has no database, no cache and no session, so it stores no sign-up detail, no email address and no
ticket. It does not log requests or their content, and Workers
Logs are switched off for the official deployment. Cloudflare, which runs the server, processes requests under its own
terms. The optional per-address rate limit counts requests per IP address for 60 seconds at Cloudflare and stores no
request content.

## Cookies

None.

## Contact

contact@vreauestimare.ro
