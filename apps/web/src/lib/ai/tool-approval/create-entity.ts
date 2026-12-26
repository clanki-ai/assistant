import { createEntitySchema } from "@clanki/contracts/ontology/types";

import type { CreateEntityApprovalDetails } from "./types.ts";

export function parseCreateEntityApprovalDetails(
  input: unknown,
): CreateEntityApprovalDetails | null {
  const parsed = createEntitySchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return { kind: "create_entity", ...parsed.data };
}

export function getCreateEntityApprovalTitle(details: CreateEntityApprovalDetails) {
  return `Create entity “${details.name}”?`;
}

export function getCreateEntityApprovalDescription() {
  return "Adds a new table. Each row gets its own id.";
}
