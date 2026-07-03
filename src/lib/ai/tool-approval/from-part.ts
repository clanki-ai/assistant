import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import { toolApprovalModules } from "./modules.ts";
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
      return toolApprovalModules.create_entity.fromInput(part.input);
    case "modify_entity":
      return toolApprovalModules.modify_entity.fromInput(part.input);
    case "create_link":
      return toolApprovalModules.create_link.fromInput(part.input);
    case "create_automation":
      return toolApprovalModules.create_automation.fromInput(part.input);
    case "update_automation":
      return toolApprovalModules.update_automation.fromInput(part.input);
    case "delete_automation":
      return toolApprovalModules.delete_automation.fromInput(part.input);
    default:
      return assertNever(part);
  }
}
