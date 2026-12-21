/**
 * Local entry: the same server over stdio, for clients and directories that start a server as a local process.
 * It runs in public mode (see src/upstream.ts): a plain fetch() to the public API, no secret, nothing stored.
 * Build with `npm run build:stdio`, run with `node dist/stdio.js`.
 */
import { serveStdio } from "@modelcontextprotocol/server/stdio";
import { createServer } from "./server";

// stdout carries the protocol, so the only diagnostic goes to stderr, and it never holds request content.
serveStdio(() => createServer({ env: {} }), { onerror: (e) => console.error("mcp error:", e.name) });
