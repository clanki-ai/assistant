import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import { createAutomationApprovalDetailsFromInput } from "./create-automation.ts";
import { createEntityApprovalDetailsFromInput } from "./create-entity.ts";
import { createLinkApprovalDetailsFromInput } from "./create-link.ts";
import { deleteAutomationApprovalDetailsFromInput } from "./delete-automation.ts";
import { modifyEntityApprovalDetailsFromInput } from "./modify-entity.ts";
import { updateAutomationApprovalDetailsFromInput } from "./update-automation.ts";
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
      return createEntityApprovalDetailsFromInput(part.input);
    case "modify_entity":
      return modifyEntityApprovalDetailsFromInput(part.input);
    case "create_link":
      return createLinkApprovalDetailsFromInput(part.input);
    case "create_automation":
      return createAutomationApprovalDetailsFromInput(part.input);
    case "update_automation":
      return updateAutomationApprovalDetailsFromInput(part.input);
    case "delete_automation":
      return deleteAutomationApprovalDetailsFromInput(part.input);
    default:
      return assertNever(part);
  }
}
