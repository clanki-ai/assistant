import { createLinkSchema, linkColumnName } from "@clanki/contracts/ontology/types";
import { parseOrNull } from "@clanki/contracts/parse";

import type { CreateLinkApprovalDetails } from "./types.ts";

export function parseCreateLinkApprovalDetails(input: unknown): CreateLinkApprovalDetails | null {
  const parsed = parseOrNull(createLinkSchema, input);
  if (!parsed) {
    return null;
  }

  return {
    kind: "create_link",
    ...parsed,
    columnName: linkColumnName(parsed.linkName),
  };
}

export function getCreateLinkApprovalTitle(details: CreateLinkApprovalDetails) {
  return `Create link on “${details.source}”?`;
}

export function getCreateLinkApprovalDescription(details: CreateLinkApprovalDetails) {
  return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
}
