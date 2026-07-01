import { approvalTitleForDetails } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalTitle(toolName: string, details: ToolApprovalDetails) {
  return approvalTitleForDetails(toolName, details);
}
