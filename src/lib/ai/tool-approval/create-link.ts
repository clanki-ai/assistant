import { linkColumnName } from "#/lib/ontology/ddl.ts";
import { createLinkSchema } from "#/lib/ontology/types.ts";

import type { CreateLinkApprovalDetails } from "./types.ts";

export function parseCreateLinkApprovalDetails(input: unknown): CreateLinkApprovalDetails | null {
  const parsed = createLinkSchema.safeParse(input);
  if (!parsed.success) {
    return null;
  }

  return {
    kind: "create_link",
    source: parsed.data.source,
    target: parsed.data.target,
    linkName: parsed.data.linkName,
    columnName: linkColumnName(parsed.data.linkName),
    required: parsed.data.required,
  };
}

export function getCreateLinkApprovalTitle(details: CreateLinkApprovalDetails) {
  return `Create link on “${details.source}”?`;
}

export function getCreateLinkApprovalDescription(details: CreateLinkApprovalDetails) {
  return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
}
