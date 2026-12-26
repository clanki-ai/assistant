import type { z } from "zod";

import { createLinkSchema, linkColumnName } from "@clanki/contracts/ontology/types";

import type { CreateLinkApprovalDetails } from "./types.ts";

function createLinkApprovalDetailsFromInput(
  input: z.output<typeof createLinkSchema>,
): CreateLinkApprovalDetails {
  return {
    kind: "create_link",
    source: input.source,
    target: input.target,
    linkName: input.linkName,
    columnName: linkColumnName(input.linkName),
    required: input.required,
  };
}

export function parseCreateLinkApprovalDetails(input: unknown): CreateLinkApprovalDetails | null {
  const parsed = createLinkSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return createLinkApprovalDetailsFromInput(parsed.data);
}

export function getCreateLinkApprovalTitle(details: CreateLinkApprovalDetails) {
  return `Create link on “${details.source}”?`;
}

export function getCreateLinkApprovalDescription(details: CreateLinkApprovalDetails) {
  return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
}
