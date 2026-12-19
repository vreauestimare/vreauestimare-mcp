import { McpServer } from "@modelcontextprotocol/server";
import { SERVER_INSTRUCTIONS, SERVER_NAME, SERVER_TITLE, SERVER_VERSION, SITE_URL } from "./meta";
import { TOOLS } from "./tools";
import type { ToolDeps } from "./tools/types";

/** A fresh server for one HTTP request (stateless: nothing survives the request). */
export function createServer(deps: ToolDeps): McpServer {
  const server = new McpServer(
    { name: SERVER_NAME, title: SERVER_TITLE, version: SERVER_VERSION, websiteUrl: SITE_URL },
    // The tool list never changes while the server runs: do not advertise change notifications.
    { instructions: SERVER_INSTRUCTIONS, capabilities: { tools: { listChanged: false } } },
  );
  for (const tool of TOOLS) tool.register(server, deps);
  return server;
}
