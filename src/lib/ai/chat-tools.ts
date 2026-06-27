import { clientTools, type UIMessage } from "@tanstack/ai-client";

import {
  createAutomationDef,
  createEntityDef,
  createLinkDef,
  deleteAutomationDef,
  deleteRowDef,
  getAutomationDef,
  insertRowsDef,
  listAutomationsDef,
  listEntitiesDef,
  listLinksDef,
  listRowsDef,
  updateAutomationDef,
  updateEntityDef,
  updateRowDef,
} from "#/lib/ai/tools/definitions.ts";

export const ontologyChatTools = clientTools(
  listEntitiesDef,
  createEntityDef,
  updateEntityDef,
  listLinksDef,
  createLinkDef,
  insertRowsDef,
  listRowsDef,
  updateRowDef,
  deleteRowDef,
  listAutomationsDef,
  getAutomationDef,
  createAutomationDef,
  updateAutomationDef,
  deleteAutomationDef,
);

export type OntologyChatTools = typeof ontologyChatTools;

export type ChatMessage = UIMessage<OntologyChatTools>;

export type ChatMessages = Array<ChatMessage>;

export type ChatToolCallPart = Extract<ChatMessage["parts"][number], { type: "tool-call" }>;

export type ApprovalToolName =
  | "create_entity"
  | "modify_entity"
  | "create_link"
  | "create_automation"
  | "update_automation"
  | "delete_automation";

export type ApprovalToolCallPart = Extract<ChatToolCallPart, { name: ApprovalToolName }>;

const approvalToolNames = [
  "create_entity",
  "modify_entity",
  "create_link",
  "create_automation",
  "update_automation",
  "delete_automation",
] as const satisfies ReadonlyArray<ApprovalToolName>;

function isApprovalToolName(name: ChatToolCallPart["name"]): name is ApprovalToolName {
  return (approvalToolNames as ReadonlyArray<string>).includes(name);
}

export function isApprovalToolCall(part: ChatToolCallPart): part is ApprovalToolCallPart {
  return isApprovalToolName(part.name);
}
