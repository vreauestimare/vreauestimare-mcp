// Smoke test with the official MCP SDK client.
// Usage: node scripts/smoke.mjs <server-url> <legacy|modern|auto> [tool-arguments-as-json]
// Lists the tools and, when arguments are given, calls find_business_page once. Prints the raw results.
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";

const [url, modeArg = "modern", argsJson] = process.argv.slice(2);
if (!url) {
  console.error("Usage: node scripts/smoke.mjs <server-url> <legacy|modern|auto> [tool-arguments-as-json]");
  process.exit(2);
}
const mode = modeArg === "modern" ? { pin: "2026-07-28" } : modeArg;

const client = new Client({ name: "smoke-test", version: "0.1.0" }, { versionNegotiation: { mode } });
await client.connect(new StreamableHTTPClientTransport(new URL(url)));
console.log("era:", client.getProtocolEra(), "version:", client.getNegotiatedProtocolVersion());
console.log("server:", JSON.stringify(client.getServerVersion()));

const { tools } = await client.listTools();
console.log("tools/list:", JSON.stringify(tools, null, 2));

if (argsJson) {
  const result = await client.callTool({ name: "find_business_page", arguments: JSON.parse(argsJson) });
  console.log("tools/call:", JSON.stringify(result, null, 2));
}
await client.close();
