import { isApprovalToolName, parseApprovalDetailsForTool } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  if (!isApprovalToolName(toolName)) {
    return { kind: "fallback" };
  }

  return parseApprovalDetailsForTool(toolName, input) ?? { kind: "fallback" };
}
