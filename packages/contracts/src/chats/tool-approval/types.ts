import type {
  automationIdSchema,
  CreateAutomationInput,
  updateAutomationToolSchema,
} from "../../automations/types.ts";
import type {
  CreateEntityInput,
  CreateLinkInput,
  UpdateEntityInput,
} from "../../ontology/types.ts";

export type CreateEntityApprovalDetails = { kind: "create_entity" } & CreateEntityInput;
export type ModifyEntityApprovalDetails = { kind: "modify_entity" } & UpdateEntityInput;
export type CreateLinkApprovalDetails = {
  kind: "create_link";
  columnName: string;
} & CreateLinkInput;

export type ToolApprovalDetails =
  | CreateEntityApprovalDetails
  | ModifyEntityApprovalDetails
  | CreateLinkApprovalDetails
  | { kind: "create_automation"; input: CreateAutomationInput }
  | { kind: "update_automation"; input: typeof updateAutomationToolSchema.Type }
  | { kind: "delete_automation"; input: typeof automationIdSchema.Type }
  | { kind: "fallback" };
