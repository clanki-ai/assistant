import { updateEntitySchema } from "#/lib/ontology/types.ts";

import type { ModifyEntityApprovalDetails } from "./types.ts";

export function parseModifyEntityApprovalDetails(
  input: unknown,
): ModifyEntityApprovalDetails | null {
  const parsed = updateEntitySchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return {
    kind: "modify_entity",
    name: parsed.data.name,
    addColumns: parsed.data.addColumns,
  };
}

export function getModifyEntityApprovalTitle(details: ModifyEntityApprovalDetails) {
  return `Add columns to “${details.name}”?`;
}

export function getModifyEntityApprovalDescription() {
  return "Adds new columns to an existing entity table.";
}
