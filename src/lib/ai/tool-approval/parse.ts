import { parseCreateEntityApprovalDetails } from "./create-entity.ts";
import { parseCreateLinkApprovalDetails } from "./create-link.ts";
import { parseModifyEntityApprovalDetails } from "./modify-entity.ts";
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

  return { kind: "fallback" };
}
