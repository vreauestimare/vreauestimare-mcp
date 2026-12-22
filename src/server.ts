import { McpServer } from "@modelcontextprotocol/server";
import { CORE_SERVER_INSTRUCTIONS, SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_TITLE, SERVER_VERSION, SITE_URL } from "./meta";
import { TOOLS } from "./tools";
import { plansTool } from "./tools/plans";
import type { ToolDeps } from "./tools/types";

/**
 * A fresh server for one HTTP request (stateless: nothing survives the request).
 * `core` leaves out the plans tool and the sentence about plans (CORE_MCP_PATH in src/meta.ts).
 */
export function createServer(deps: ToolDeps, core = false): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: SERVER_TITLE, version: SERVER_VERSION, websiteUrl: SITE_URL },
    // The tool list never changes while the server runs: do not advertise change notifications.
    { instructions: core ? CORE_SERVER_INSTRUCTIONS : SERVER_INSTRUCTIONS, capabilities: { tools: { listChanged: false } } },
  );
  for (const tool of TOOLS) if (!core || tool !== plansTool) tool.register(server, deps);
  return server;
}
