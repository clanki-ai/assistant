import type { ModifyEntityToolInput } from "./input-types.ts";
import type { ModifyEntityApprovalDetails } from "./types.ts";

export function modifyEntityApprovalDetailsFromInput(
  input: ModifyEntityToolInput,
): ModifyEntityApprovalDetails {
  return {
    kind: "modify_entity",
    name: input.name,
    addColumns: input.addColumns.map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
    })),
  };
}

export function getModifyEntityApprovalTitle(details: ModifyEntityApprovalDetails) {
  return `Add columns to “${details.name}”?`;
}

export function getModifyEntityApprovalDescription() {
  return "Adds new columns to an existing entity table.";
}
