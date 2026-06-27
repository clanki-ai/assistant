import { linkColumnName } from "#/lib/ontology/ddl.ts";
import { createLinkSchema } from "#/lib/ontology/types.ts";

import type { CreateLinkToolInput } from "./input-types.ts";
import type { CreateLinkApprovalDetails } from "./types.ts";

export function createLinkApprovalDetailsFromInput(
  input: CreateLinkToolInput,
): CreateLinkApprovalDetails {
  return {
    kind: "create_link",
    source: input.source,
    target: input.target,
    linkName: input.linkName,
    columnName: linkColumnName(input.linkName),
    required: input.required ?? false,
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
