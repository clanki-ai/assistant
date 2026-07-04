import { parseApprovalDetails } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  return parseApprovalDetails(toolName, input);
}
