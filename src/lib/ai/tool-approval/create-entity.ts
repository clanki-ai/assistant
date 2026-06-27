import { createEntitySchema } from "#/lib/ontology/types.ts";

import type { CreateEntityToolInput } from "./input-types.ts";
import type { CreateEntityApprovalDetails } from "./types.ts";

export function createEntityApprovalDetailsFromInput(
  input: CreateEntityToolInput,
): CreateEntityApprovalDetails {
  return {
    kind: "create_entity",
    name: input.name,
    description: input.description,
    columns: (input.columns ?? []).map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
      description: column.description,
    })),
  };
}

export function parseCreateEntityApprovalDetails(
  input: unknown,
): CreateEntityApprovalDetails | null {
  const parsed = createEntitySchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return createEntityApprovalDetailsFromInput(parsed.data);
}

export function getCreateEntityApprovalTitle(details: CreateEntityApprovalDetails) {
  return `Create entity “${details.name}”?`;
}

export function getCreateEntityApprovalDescription() {
  return "Registers a new ontology table with an auto-generated id column.";
}
