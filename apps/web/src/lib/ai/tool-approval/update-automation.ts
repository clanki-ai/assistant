import type { z } from "zod";

import { updateAutomationToolSchema } from "@clanki/contracts/automations/types";

import type { UpdateAutomationApprovalDetails } from "./types.ts";

function updateAutomationApprovalDetailsFromInput(
  input: z.output<typeof updateAutomationToolSchema>,
): UpdateAutomationApprovalDetails {
  return {
    kind: "update_automation",
    id: input.id,
    input,
  };
}

export function parseUpdateAutomationApprovalDetails(
  input: unknown,
): UpdateAutomationApprovalDetails | null {
  const parsed = updateAutomationToolSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return updateAutomationApprovalDetailsFromInput(parsed.data);
}

export function getUpdateAutomationApprovalTitle(details: UpdateAutomationApprovalDetails) {
  return `Update automation #${details.id}?`;
}

export function getUpdateAutomationApprovalDescription(details: UpdateAutomationApprovalDetails) {
  const fields = [
    details.input.name === undefined ? null : "name",
    details.input.description === undefined ? null : "description",
    details.input.enabled === undefined ? null : "enabled",
    details.input.definition === undefined ? null : "definition",
  ].filter((field): field is string => field !== null);

  if (fields.length === 0) {
    return "No changes specified";
  }

  return `Changes: ${fields.join(", ")}`;
}
