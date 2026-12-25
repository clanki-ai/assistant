import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

export type CreateEntityToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "create_entity" }>["input"]
>;

export type ModifyEntityToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "modify_entity" }>["input"]
>;

export type CreateLinkToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "create_link" }>["input"]
>;

export type CreateAutomationToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "create_automation" }>["input"]
>;

export type UpdateAutomationToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "update_automation" }>["input"]
>;

export type DeleteAutomationToolInput = NonNullable<
  Extract<ApprovalToolCallPart, { name: "delete_automation" }>["input"]
>;
