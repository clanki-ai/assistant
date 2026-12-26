import { automationIdSchema } from "@clanki/contracts/automations/types";

import type { DeleteAutomationApprovalDetails } from "./types.ts";

export function parseDeleteAutomationApprovalDetails(
  input: unknown,
): DeleteAutomationApprovalDetails | null {
  const parsed = automationIdSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return { kind: "delete_automation", id: parsed.data.id, input: parsed.data };
}

export function getDeleteAutomationApprovalTitle(details: DeleteAutomationApprovalDetails) {
  return `Delete automation #${details.id}?`;
}

export function getDeleteAutomationApprovalDescription() {
  return "This permanently removes the automation and cannot be undone.";
}
