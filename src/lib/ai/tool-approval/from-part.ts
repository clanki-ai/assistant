import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import { approvalHandlers } from "./registry.ts";
import type { ToolApprovalDetails } from "./types.ts";

function assertNever(value: never): never {
  throw new Error(`Unhandled approval tool: ${String(value)}`);
}

export function toolApprovalDetailsFromPart(part: ApprovalToolCallPart): ToolApprovalDetails {
  if (!part.input) {
    return { kind: "fallback" };
  }

  switch (part.name) {
    case "create_entity":
      return approvalHandlers.create_entity.toDetails(part.input);
    case "modify_entity":
      return approvalHandlers.modify_entity.toDetails(part.input);
    case "create_link":
      return approvalHandlers.create_link.toDetails(part.input);
    case "create_automation":
      return approvalHandlers.create_automation.toDetails(part.input);
    case "update_automation":
      return approvalHandlers.update_automation.toDetails(part.input);
    case "delete_automation":
      return approvalHandlers.delete_automation.toDetails(part.input);
    default:
      return assertNever(part);
  }
}
