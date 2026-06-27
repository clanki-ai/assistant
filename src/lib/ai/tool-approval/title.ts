import { getCreateEntityApprovalTitle } from "./create-entity.ts";
import { getCreateLinkApprovalTitle } from "./create-link.ts";
import { getModifyEntityApprovalTitle } from "./modify-entity.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalTitle(toolName: string, details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return getCreateEntityApprovalTitle(details);
    case "modify_entity":
      return getModifyEntityApprovalTitle(details);
    case "create_link":
      return getCreateLinkApprovalTitle(details);
    default:
      return `Approve ${toolName.replaceAll("_", " ")}?`;
  }
}
