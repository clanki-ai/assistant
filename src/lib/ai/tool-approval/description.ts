import { getCreateEntityApprovalDescription } from "./create-entity.ts";
import { getCreateLinkApprovalDescription } from "./create-link.ts";
import { getModifyEntityApprovalDescription } from "./modify-entity.ts";
import type { ToolApprovalDetails } from "./types.ts";

export function getToolApprovalDescription(details: ToolApprovalDetails) {
  switch (details.kind) {
    case "create_entity":
      return getCreateEntityApprovalDescription();
    case "modify_entity":
      return getModifyEntityApprovalDescription();
    case "create_link":
      return getCreateLinkApprovalDescription(details);
    default:
      return null;
  }
}
