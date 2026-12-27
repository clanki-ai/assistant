import type {
  automationIdSchema,
  CreateAutomationToolInput,
  updateAutomationToolSchema,
} from "../../automations/types.ts";
import type {
  CreateEntityInput,
  CreateLinkInput,
  UpdateEntityInput,
} from "../../ontology/types.ts";

export type ToolApprovalDetails =
  | ({ kind: "create_entity" } & CreateEntityInput)
  | ({ kind: "modify_entity" } & UpdateEntityInput)
  | ({ kind: "create_link"; columnName: string } & CreateLinkInput)
  | { kind: "create_automation"; input: CreateAutomationToolInput }
  | { kind: "update_automation"; input: typeof updateAutomationToolSchema.Type }
  | { kind: "delete_automation"; input: typeof automationIdSchema.Type }
  | { kind: "fallback" };

export type ApprovalChange = "added" | "removed";

/** Names are apart from the text around them, so that they cannot pass for it. */
export type Inline = ReadonlyArray<string | { readonly code: string }>;

export type ApprovalValue = { name: string; value: Inline; change?: ApprovalChange | undefined };

export type ApprovalBlock =
  | { type: "text"; text: Inline; change?: ApprovalChange | undefined }
  | { type: "warning"; text: string }
  /** Can be folded, and keeps its lines. */
  | {
      type: "long";
      title: string | null;
      text: string;
      isCode: boolean;
      change?: ApprovalChange | undefined;
    }
  | { type: "values"; title: string | null; values: ApprovalValue[] };
