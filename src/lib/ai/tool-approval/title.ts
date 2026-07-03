import { toolApprovalModules } from "./modules.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalTitle(toolName: string, details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return toolApprovalModules.create_entity.title(details);
    case "modify_entity":
      return toolApprovalModules.modify_entity.title(details);
    case "create_link":
      return toolApprovalModules.create_link.title(details);
    case "create_automation":
      return toolApprovalModules.create_automation.title(details);
    case "update_automation":
      return toolApprovalModules.update_automation.title(details);
    case "delete_automation":
      return toolApprovalModules.delete_automation.title(details);
    default:
      return `Approve ${toolName.replaceAll("_", " ")}?`;
  }
}
