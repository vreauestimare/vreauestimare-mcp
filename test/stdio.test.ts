/**
 * The local stdio entry, end to end: the bundle is built the way `npm run build:stdio` builds it, started as a
 * process and asked for its tools with the official SDK client. Nothing here calls the API.
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/client";
import { StdioClientTransport } from "@modelcontextprotocol/client/stdio";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { SERVER_NAME, SERVER_VERSION } from "../src/meta";
import { TOOLS } from "../src/tools";

let dir: string;
let bundle: string;

beforeAll(() => {
  dir = mkdtempSync(join(tmpdir(), "ve-mcp-stdio-"));
  bundle = join(dir, "stdio.js");
  execFileSync("node_modules/.bin/esbuild", ["src/stdio.ts", "--bundle", "--platform=node", "--format=esm", "--target=node22", `--outfile=${bundle}`, "--log-level=error"]);
});

afterAll(() => rmSync(dir, { recursive: true, force: true }));

describe("stdio entry", () => {
  for (const mode of ["legacy", { pin: "2026-07-28" }] as const) {
    it(`lists every tool (${typeof mode === "string" ? mode : "modern"})`, async () => {
      const client = new Client({ name: "Example Client", version: "1.0.0" }, { versionNegotiation: { mode } });
      await client.connect(new StdioClientTransport({ command: process.execPath, args: [bundle] }));
      try {
        expect(client.getServerVersion()).toMatchObject({ name: SERVER_NAME, version: SERVER_VERSION });
        const { tools } = await client.listTools();
        expect(tools.map((t) => t.name).sort()).toEqual(TOOLS.map((t) => t.name).sort());
      } finally {
        await client.close();
      }
    });
  }
});
