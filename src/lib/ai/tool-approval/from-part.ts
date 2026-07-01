import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import { toolApprovalRegistry } from "./registry.ts";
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
      return toolApprovalRegistry.create_entity.fromInput(part.input);
    case "modify_entity":
      return toolApprovalRegistry.modify_entity.fromInput(part.input);
    case "create_link":
      return toolApprovalRegistry.create_link.fromInput(part.input);
    case "create_automation":
      return toolApprovalRegistry.create_automation.fromInput(part.input);
    case "update_automation":
      return toolApprovalRegistry.update_automation.fromInput(part.input);
    case "delete_automation":
      return toolApprovalRegistry.delete_automation.fromInput(part.input);
    default:
      return assertNever(part);
  }
}
