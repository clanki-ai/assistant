import { createEntitySchema } from "../../ontology/types.ts";
import { parseOrNull } from "../../parse.ts";

import type { CreateEntityApprovalDetails } from "./types.ts";

export function parseCreateEntityApprovalDetails(
  input: unknown,
): CreateEntityApprovalDetails | null {
  const parsed = parseOrNull(createEntitySchema, input);
  if (!parsed) {
    return null;
  }

  return { kind: "create_entity", ...parsed };
}

export function getCreateEntityApprovalTitle(details: CreateEntityApprovalDetails) {
  return `Create entity “${details.name}”?`;
}

export function getCreateEntityApprovalDescription() {
  return "Adds a new table. Each row gets its own id.";
}
