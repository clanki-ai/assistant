import { automationIdSchema } from "#/lib/automations/types.ts";

import type { DeleteAutomationToolInput } from "./input-types.ts";
import type { DeleteAutomationApprovalDetails } from "./types.ts";

export function deleteAutomationApprovalDetailsFromInput(
  input: DeleteAutomationToolInput,
): DeleteAutomationApprovalDetails {
  return {
    kind: "delete_automation",
    id: input.id,
    input,
  };
}

export function parseDeleteAutomationApprovalDetails(
  input: unknown,
): DeleteAutomationApprovalDetails | null {
  const parsed = automationIdSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return deleteAutomationApprovalDetailsFromInput(parsed.data);
}

export function getDeleteAutomationApprovalTitle(details: DeleteAutomationApprovalDetails) {
  return `Delete automation #${details.id}?`;
}

export function getDeleteAutomationApprovalDescription() {
  return "This permanently removes the automation and cannot be undone.";
}
