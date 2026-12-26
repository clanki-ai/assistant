import { updateAutomationToolSchema } from "@clanki/contracts/automations/types";
import { parseOrNull } from "@clanki/contracts/parse";

import type { UpdateAutomationApprovalDetails } from "./types.ts";

export function parseUpdateAutomationApprovalDetails(
  input: unknown,
): UpdateAutomationApprovalDetails | null {
  const parsed = parseOrNull(updateAutomationToolSchema, input);
  if (!parsed) {
    return null;
  }

  return { kind: "update_automation", id: parsed.id, input: parsed };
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
