import { parseCreateAutomationApprovalDetails } from "./create-automation.ts";
import { parseCreateEntityApprovalDetails } from "./create-entity.ts";
import { parseCreateLinkApprovalDetails } from "./create-link.ts";
import { parseDeleteAutomationApprovalDetails } from "./delete-automation.ts";
import { parseModifyEntityApprovalDetails } from "./modify-entity.ts";
import { parseUpdateAutomationApprovalDetails } from "./update-automation.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  if (toolName === "create_entity") {
    return parseCreateEntityApprovalDetails(input) ?? { kind: "fallback" };
  }

  if (toolName === "modify_entity") {
    return parseModifyEntityApprovalDetails(input) ?? { kind: "fallback" };
  }

  if (toolName === "create_link") {
    return parseCreateLinkApprovalDetails(input) ?? { kind: "fallback" };
  }

  if (toolName === "create_automation") {
    return parseCreateAutomationApprovalDetails(input) ?? { kind: "fallback" };
  }

  if (toolName === "update_automation") {
    return parseUpdateAutomationApprovalDetails(input) ?? { kind: "fallback" };
  }

  if (toolName === "delete_automation") {
    return parseDeleteAutomationApprovalDetails(input) ?? { kind: "fallback" };
  }

  return { kind: "fallback" };
}
