import type { z } from "zod";

import { automationIdSchema } from "@clanki/contracts/automations/types";

import type { DeleteAutomationApprovalDetails } from "./types.ts";

function deleteAutomationApprovalDetailsFromInput(
  input: z.output<typeof automationIdSchema>,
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
