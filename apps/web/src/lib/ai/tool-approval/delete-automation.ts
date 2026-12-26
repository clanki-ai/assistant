import { automationIdSchema } from "@clanki/contracts/automations/types";
import { parseOrNull } from "@clanki/contracts/parse";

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
