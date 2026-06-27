import type { ColumnDescription, EntityColumn } from "#/lib/ontology/types.ts";

import type {
  CreateAutomationToolInput,
  DeleteAutomationToolInput,
  UpdateAutomationToolInput,
} from "./input-types.ts";

export type CreateEntityApprovalDetails = {
  kind: "create_entity";
  name: string;
  description?: string;
  columns: Array<EntityColumn>;
};

export type ModifyEntityApprovalDetails = {
  kind: "modify_entity";
  name: string;
  description?: string | null;
  addColumns: Array<EntityColumn>;
  setColumnDescriptions: Array<ColumnDescription>;
};

export type CreateLinkApprovalDetails = {
  kind: "create_link";
  source: string;
  target: string;
  linkName: string;
  columnName: string;
  required: boolean;
};

export type CreateAutomationApprovalDetails = {
  kind: "create_automation";
  name: string;
  enabled: boolean;
  triggerType: string;
  triggerEntity: string;
  stepCount: number;
  input: CreateAutomationToolInput;
};

export type UpdateAutomationApprovalDetails = {
  kind: "update_automation";
  id: number;
  input: UpdateAutomationToolInput;
};

export type DeleteAutomationApprovalDetails = {
  kind: "delete_automation";
  id: number;
  input: DeleteAutomationToolInput;
};

export type FallbackApprovalDetails = {
  kind: "fallback";
};

export type ToolApprovalDetails =
  | CreateEntityApprovalDetails
  | ModifyEntityApprovalDetails
  | CreateLinkApprovalDetails
  | CreateAutomationApprovalDetails
  | UpdateAutomationApprovalDetails
  | DeleteAutomationApprovalDetails
  | FallbackApprovalDetails;
