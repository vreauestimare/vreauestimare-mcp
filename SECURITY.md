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
- The official deployment has one secret, `PORTAL_KEY`, set as a Cloudflare Worker secret. It lets the API trust the
  client IP address this server forwards. It is never in the repository, and a self-hosted copy works without it.
- Input is validated before any call to the API. Phone numbers and email addresses are refused as search keys.
- Links returned to the client are accepted only when they are HTTPS links on `vreauestimare.ro`.
- Browser requests from other origins are refused with `403`. No cookies are set.
