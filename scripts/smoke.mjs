// Smoke test with the official MCP SDK client.
// Usage: node scripts/smoke.mjs <server-url> <legacy|modern|auto> [tool-arguments-as-json]
// Lists the tools, calls the read-only list_signup_options once and, when arguments are given, calls find_business_page once.
// Prints the raw results (the list as counts).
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

// The only sign-up tool the smoke test calls is the read-only list. It never starts a sign-up and never sends an email.
const options = await client.callTool({ name: "list_signup_options", arguments: {} });
const lists = options.structuredContent;
console.log("list_signup_options:", options.isError ? JSON.stringify(options) : `${lists.towns.length} towns, ${lists.fields_of_activity.length} fields of activity, ${lists.fields.length} fields`);

if (argsJson) {
  const result = await client.callTool({ name: "find_business_page", arguments: JSON.parse(argsJson) });
  console.log("tools/call:", JSON.stringify(result, null, 2));
}
await client.close();
