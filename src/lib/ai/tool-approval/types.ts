import type { EntityColumn } from "#/lib/ontology/types.ts";

export type CreateEntityApprovalDetails = {
  kind: "create_entity";
  name: string;
  columns: Array<EntityColumn>;
};

export type ModifyEntityApprovalDetails = {
  kind: "modify_entity";
  name: string;
  addColumns: Array<EntityColumn>;
};

export type CreateLinkApprovalDetails = {
  kind: "create_link";
  source: string;
  target: string;
  linkName: string;
  columnName: string;
  required: boolean;
};

export type FallbackApprovalDetails = {
  kind: "fallback";
};

export type ToolApprovalDetails =
  | CreateEntityApprovalDetails
  | ModifyEntityApprovalDetails
  | CreateLinkApprovalDetails
  | FallbackApprovalDetails;
