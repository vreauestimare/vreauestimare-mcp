# Security policy

## Reporting a vulnerability

Email contact@vreauestimare.ro with a description of the issue and the steps to reproduce it. Please do not open a
public issue for a vulnerability. We aim to acknowledge a report within 3 working days.

## Scope

- This repository: the MCP server at `https://mcp.vreauestimare.ro/mcp` and its code.
- The API it calls (`https://cont.vreauestimare.ro/api/agent`) is operated by VreauEstimare.ro; reports about it go
  to the same address.

## Design notes for reviewers

- The server is unauthenticated and stateless. It holds no user data and no credentials in the repository.
- The server needs no secret. An optional one, `PORTAL_KEY`, set as a Cloudflare Worker secret, lets the API trust the
  client IP address this server forwards. It is never in the repository, and a self-hosted copy works without it.
- Input is validated before any call to the API. Phone numbers and email addresses are refused as search keys.
- URL fields returned to the client are accepted only when they are plain HTTPS links on `vreauestimare.ro` (no user
  name, password or port). Text fields (a business name, the next step) are text written by the site, a public
  register or a business: they are capped in length and stripped of control characters, and should be read as data.
- One JSON-RPC message per HTTP request, at most 16 KiB; batches are refused. Each tool call makes at most one request
  to the API, and answers larger than 256 KiB are refused.
- Browser requests from any origin other than the server's own public origin are refused with `403`. No cookies are set.
