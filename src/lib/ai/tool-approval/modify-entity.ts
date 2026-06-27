import { updateEntitySchema } from "#/lib/ontology/types.ts";

import type { ModifyEntityToolInput } from "./input-types.ts";
import type { ModifyEntityApprovalDetails } from "./types.ts";

export function modifyEntityApprovalDetailsFromInput(
  input: ModifyEntityToolInput,
): ModifyEntityApprovalDetails {
  return {
    kind: "modify_entity",
    name: input.name,
    description: input.description,
    addColumns: (input.addColumns ?? []).map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
      description: column.description,
    })),
    setColumnDescriptions: input.setColumnDescriptions ?? [],
  };
}

export function parseModifyEntityApprovalDetails(
  input: unknown,
): ModifyEntityApprovalDetails | null {
  const parsed = updateEntitySchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return modifyEntityApprovalDetailsFromInput(parsed.data);
}

export function getModifyEntityApprovalTitle(details: ModifyEntityApprovalDetails) {
  if (details.addColumns.length > 0) {
    return `Add columns to “${details.name}”?`;
  }

  return `Update “${details.name}”?`;
}

export function getModifyEntityApprovalDescription() {
  return "Updates an existing entity's columns and documentation.";
}
