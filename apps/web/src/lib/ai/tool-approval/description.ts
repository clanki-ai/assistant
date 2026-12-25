import { getCreateAutomationApprovalDescription } from "./create-automation.ts";
import { getCreateEntityApprovalDescription } from "./create-entity.ts";
import { getCreateLinkApprovalDescription } from "./create-link.ts";
import { getDeleteAutomationApprovalDescription } from "./delete-automation.ts";
import { getModifyEntityApprovalDescription } from "./modify-entity.ts";
import { getUpdateAutomationApprovalDescription } from "./update-automation.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return getCreateEntityApprovalDescription();
    case "modify_entity":
      return getModifyEntityApprovalDescription();
    case "create_link":
      return getCreateLinkApprovalDescription(details);
    case "create_automation":
      return getCreateAutomationApprovalDescription(details);
    case "update_automation":
      return getUpdateAutomationApprovalDescription(details);
    case "delete_automation":
      return getDeleteAutomationApprovalDescription();
    default:
      return null;
  }
}
