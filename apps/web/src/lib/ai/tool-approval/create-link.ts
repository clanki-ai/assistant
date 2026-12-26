import { createLinkSchema, linkColumnName } from "@clanki/contracts/ontology/types";

import type { CreateLinkApprovalDetails } from "./types.ts";

export function parseCreateLinkApprovalDetails(input: unknown): CreateLinkApprovalDetails | null {
  const parsed = createLinkSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return {
    kind: "create_link",
    ...parsed.data,
    columnName: linkColumnName(parsed.data.linkName),
  };
}

export function getCreateLinkApprovalTitle(details: CreateLinkApprovalDetails) {
  return `Create link on “${details.source}”?`;
}

export function getCreateLinkApprovalDescription(details: CreateLinkApprovalDetails) {
  return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
}
