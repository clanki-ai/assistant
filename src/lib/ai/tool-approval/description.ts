import { getApprovalDescription } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  return getApprovalDescription(details);
}
