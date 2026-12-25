import type { CreateEntityToolInput } from "./input-types.ts";
import type { CreateEntityApprovalDetails } from "./types.ts";

export function createEntityApprovalDetailsFromInput(
  input: CreateEntityToolInput,
): CreateEntityApprovalDetails {
  return {
    kind: "create_entity",
    name: input.name,
    columns: (input.columns ?? []).map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
    })),
  };
}

export function getCreateEntityApprovalTitle(details: CreateEntityApprovalDetails) {
  return `Create entity “${details.name}”?`;
}

export function getCreateEntityApprovalDescription() {
  return "Registers a new ontology table with an auto-generated id column.";
}
