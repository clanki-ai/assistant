import type { z } from "zod";

import type { EntityColumn } from "@clanki/contracts/ontology/types";

import type {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";

export type CreateEntityApprovalDetails = {
  kind: "create_entity";
  name: string;
  columns: EntityColumn[];
};

export type ModifyEntityApprovalDetails = {
  kind: "modify_entity";
  name: string;
  addColumns: EntityColumn[];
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
  input: z.output<typeof createAutomationSchema>;
};

export type UpdateAutomationApprovalDetails = {
  kind: "update_automation";
  id: number;
  input: z.output<typeof updateAutomationToolSchema>;
};

export type DeleteAutomationApprovalDetails = {
  kind: "delete_automation";
  id: number;
  input: z.output<typeof automationIdSchema>;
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
