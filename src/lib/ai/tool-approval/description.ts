import { approvalDescriptionForDetails } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  return approvalDescriptionForDetails(details);
}
