import { createEntitySchema } from "@clanki/contracts/ontology/types";
import { parseOrNull } from "@clanki/contracts/parse";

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
