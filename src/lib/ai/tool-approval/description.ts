import { toolApprovalModules } from "./modules.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return toolApprovalModules.create_entity.description(details);
    case "modify_entity":
      return toolApprovalModules.modify_entity.description(details);
    case "create_link":
      return toolApprovalModules.create_link.description(details);
    case "create_automation":
      return toolApprovalModules.create_automation.description(details);
    case "update_automation":
      return toolApprovalModules.update_automation.description(details);
    case "delete_automation":
      return toolApprovalModules.delete_automation.description(details);
    default:
      return null;
  }
}
