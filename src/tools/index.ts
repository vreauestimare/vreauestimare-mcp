/** Every tool this server exposes, in the order tools/list returns them. Adding a tool: a new file plus one line here. */
import { findBusinessPageTool } from "./find_business_page";
import type { ToolModule } from "./types";

export const TOOLS: readonly ToolModule[] = [findBusinessPageTool];
