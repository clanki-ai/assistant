import type { UpdateAutomationToolInput } from "./input-types.ts";
import type { UpdateAutomationApprovalDetails } from "./types.ts";

export function updateAutomationApprovalDetailsFromInput(
  input: UpdateAutomationToolInput,
): UpdateAutomationApprovalDetails {
  return {
    kind: "update_automation",
    id: input.id,
    input,
  };
}

export function getUpdateAutomationApprovalTitle(details: UpdateAutomationApprovalDetails) {
  return `Update automation #${details.id}?`;
}

export function getUpdateAutomationApprovalDescription(details: UpdateAutomationApprovalDetails) {
  const fields = [
    details.input.name !== undefined ? "name" : null,
    details.input.description !== undefined ? "description" : null,
    details.input.enabled !== undefined ? "enabled" : null,
    details.input.definition !== undefined ? "definition" : null,
  ].filter((field): field is string => field !== null);

  if (fields.length === 0) {
    return "No changes specified";
  }

  return `Changes: ${fields.join(", ")}`;
}
