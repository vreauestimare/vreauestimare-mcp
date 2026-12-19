import type { McpServer, ServerContext } from "@modelcontextprotocol/server";
import { CLIENT_INFO_META_KEY } from "@modelcontextprotocol/server";
import { cleanClientName, type Caller, type Env } from "../upstream";

/** What every tool gets from the request that is being served. */
export type ToolDeps = {
  env: Env;
  /** The MCP client's IP address (CF-Connecting-IP), when known. */
  ip?: string;
};

/** A tool is one file exporting one of these; src/tools/index.ts lists them. */
export type ToolModule = {
  name: string;
  title: string;
  /** One line for the home page. */
  summary: string;
  readOnly: boolean;
  register: (server: McpServer, deps: ToolDeps) => void;
};

/** The self-reported client name of this request (2026-07-28 per-request metadata), cleaned for a header. */
export function callerOf(deps: ToolDeps, ctx: ServerContext): Caller {
  const envelope = (ctx.mcpReq.envelope ?? {}) as Record<string, unknown>;
  const meta = (ctx.mcpReq._meta ?? {}) as Record<string, unknown>;
  const info = (envelope["clientInfo"] ?? envelope[CLIENT_INFO_META_KEY] ?? meta[CLIENT_INFO_META_KEY]) as
    | { name?: unknown }
    | undefined;
  return { ip: deps.ip, clientName: cleanClientName(info?.name) };
}

/** A successful result: structured content plus the same JSON as text. */
export function okResult<T extends Record<string, unknown>>(data: T) {
  return { content: [{ type: "text" as const, text: JSON.stringify(data) }], structuredContent: data };
}

/**
 * The annotations every tool states. All of this server's tools reach VreauEstimare.ro (open world) and none deletes or
 * overwrites anything a person has. `readOnly` is false only for a tool that makes the site send an email. Such a tool
 * also states `destructiveHint: true`: an email cannot be taken back, and a client should ask the person before the call.
 */
export function annotations(title: string, hints: { readOnly: boolean; idempotent: boolean }) {
  return { title, readOnlyHint: hints.readOnly, destructiveHint: !hints.readOnly, idempotentHint: hints.idempotent, openWorldHint: true };
}

export type ToolError = { code: string; message: string; next_action: string; retry_after_seconds?: number };

/** A tool execution error the model can act on. */
export function errorResult(error: ToolError) {
  return { isError: true as const, content: [{ type: "text" as const, text: JSON.stringify({ error }) }] };
}
