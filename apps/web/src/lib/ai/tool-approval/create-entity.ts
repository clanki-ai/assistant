import type { z } from "zod";

import { createEntitySchema } from "@clanki/contracts/ontology/types";

import type { CreateEntityApprovalDetails } from "./types.ts";

function createEntityApprovalDetailsFromInput(
  input: z.output<typeof createEntitySchema>,
): CreateEntityApprovalDetails {
  return {
    kind: "create_entity",
    name: input.name,
    columns: input.columns.map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required,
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
  return "Adds a new table. Each row gets its own id.";
}
