import { getCreateAutomationApprovalTitle } from "./create-automation.ts";
import { getCreateEntityApprovalTitle } from "./create-entity.ts";
import { getCreateLinkApprovalTitle } from "./create-link.ts";
import { getDeleteAutomationApprovalTitle } from "./delete-automation.ts";
import { getModifyEntityApprovalTitle } from "./modify-entity.ts";
import { getUpdateAutomationApprovalTitle } from "./update-automation.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalTitle(toolName: string, details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return getCreateEntityApprovalTitle(details);
    case "modify_entity":
      return getModifyEntityApprovalTitle(details);
    case "create_link":
      return getCreateLinkApprovalTitle(details);
    case "create_automation":
      return getCreateAutomationApprovalTitle(details);
    case "update_automation":
      return getUpdateAutomationApprovalTitle(details);
    case "delete_automation":
      return getDeleteAutomationApprovalTitle(details);
    default:
      return `Approve ${toolName.replaceAll("_", " ")}?`;
  }
}
