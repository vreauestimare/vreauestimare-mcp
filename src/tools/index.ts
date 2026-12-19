/** Every tool this server exposes, in the order tools/list returns them. Adding a tool: its module plus one line here. */
import { claimStatusTool, sendClaimEmailTool, startClaimTool, verifyBadgeTool } from "./claim";
import { findBusinessPageTool } from "./find_business_page";
import { plansTool } from "./plans";
import { checkSignupTool, listSignupOptionsTool, sendSignupTool, signupStatusTool, startSignupTool } from "./signup";
import type { ToolModule } from "./types";

export const TOOLS: readonly ToolModule[] = [
  findBusinessPageTool, startClaimTool, sendClaimEmailTool, verifyBadgeTool, claimStatusTool, plansTool,
  listSignupOptionsTool, startSignupTool, checkSignupTool, sendSignupTool, signupStatusTool,
];
