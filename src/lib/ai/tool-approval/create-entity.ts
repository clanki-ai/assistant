import { createEntitySchema } from "#/lib/ontology/types.ts";

import type { CreateEntityApprovalDetails } from "./types.ts";

export function parseCreateEntityApprovalDetails(
  input: unknown,
): CreateEntityApprovalDetails | null {
  const parsed = createEntitySchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return {
    kind: "create_entity",
    name: parsed.data.name,
    columns: parsed.data.columns,
  };
}

export function getCreateEntityApprovalTitle(details: CreateEntityApprovalDetails) {
  return `Create entity “${details.name}”?`;
}

export function getCreateEntityApprovalDescription() {
  return "Registers a new ontology table with an auto-generated id column.";
}
