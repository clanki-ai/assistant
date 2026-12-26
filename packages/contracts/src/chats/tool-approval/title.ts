import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalTitle(toolName: string, details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return `Create entity “${details.name}”?`;
    case "modify_entity":
      return `Add columns to “${details.name}”?`;
    case "create_link":
      return `Create link on “${details.source}”?`;
    case "create_automation":
      return `Create automation “${details.input.name}”?`;
    case "update_automation":
      return `Update automation #${details.input.id}?`;
    case "delete_automation":
      return `Delete automation #${details.input.id}?`;
    case "fallback":
      return `Approve ${toolName.replaceAll("_", " ")}?`;
  }
}
