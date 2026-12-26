import { updateEntitySchema } from "@clanki/contracts/ontology/types";
import { parseOrNull } from "@clanki/contracts/parse";

import type { ModifyEntityApprovalDetails } from "./types.ts";

export function parseModifyEntityApprovalDetails(
  input: unknown,
): ModifyEntityApprovalDetails | null {
  const parsed = parseOrNull(updateEntitySchema, input);
  if (!parsed) {
    return null;
  }

  return { kind: "modify_entity", ...parsed };
}

export function getModifyEntityApprovalTitle(details: ModifyEntityApprovalDetails) {
  return `Add columns to “${details.name}”?`;
}

export function getModifyEntityApprovalDescription() {
  return "Adds new columns to an existing entity table.";
}
