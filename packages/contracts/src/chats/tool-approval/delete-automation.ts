import { automationIdSchema } from "../../automations/types.ts";
import { parseOrNull } from "../../parse.ts";

import type { DeleteAutomationApprovalDetails } from "./types.ts";

export function parseDeleteAutomationApprovalDetails(
  input: unknown,
): DeleteAutomationApprovalDetails | null {
  const parsed = parseOrNull(automationIdSchema, input);
  if (!parsed) {
    return null;
  }

  return { kind: "delete_automation", id: parsed.id, input: parsed };
}

export function getDeleteAutomationApprovalTitle(details: DeleteAutomationApprovalDetails) {
  return `Delete automation #${details.id}?`;
}

export function getDeleteAutomationApprovalDescription() {
  return "This permanently removes the automation and cannot be undone.";
}
