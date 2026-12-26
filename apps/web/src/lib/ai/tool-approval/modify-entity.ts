import type { z } from "zod";

import { updateEntitySchema } from "@clanki/contracts/ontology/types";

import type { ModifyEntityApprovalDetails } from "./types.ts";

function modifyEntityApprovalDetailsFromInput(
  input: z.output<typeof updateEntitySchema>,
): ModifyEntityApprovalDetails {
  return {
    kind: "modify_entity",
    name: input.name,
    addColumns: input.addColumns.map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required,
    })),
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
  return `Add columns to “${details.name}”?`;
}

export function getModifyEntityApprovalDescription() {
  return "Adds new columns to an existing entity table.";
}
