import type { deleteAppSchema, SaveAppInput } from "@clanki/contracts/apps/types";
import type {
  automationIdSchema,
  CreateAutomationToolInput,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";
import type {
  ClickPlan,
  FillPlan,
  OpenPagePlan,
  PressKeyPlan,
} from "@clanki/contracts/chats/browse";
import type {
  AddEventPlan,
  ChangeEventPlan,
  DeleteEventPlan,
} from "@clanki/contracts/integrations/icloud-events";
import type {
  ChangeColumnTypeInput,
  CreateEntityInput,
  CreateLinkInput,
  UpdateEntityInput,
} from "@clanki/contracts/ontology/types";

export type ToolApprovalDetails =
  | ({ kind: "create_entity" } & CreateEntityInput)
  | ({ kind: "modify_entity" } & UpdateEntityInput)
  | ({ kind: "change_column_type" } & ChangeColumnTypeInput)
  | ({ kind: "create_link" } & CreateLinkInput)
  | { kind: "create_automation"; input: CreateAutomationToolInput }
  | { kind: "update_automation"; input: typeof updateAutomationToolSchema.Type }
  | { kind: "delete_automation"; input: typeof automationIdSchema.Type }
  | {
      kind: "save_app";
      input: Omit<SaveAppInput, "tables"> & Partial<Pick<SaveAppInput, "tables">>;
    }
  | { kind: "delete_app"; input: typeof deleteAppSchema.Type }
  | { kind: "add_event"; plan: AddEventPlan }
  | { kind: "change_event"; plan: ChangeEventPlan }
  | { kind: "delete_event"; plan: DeleteEventPlan }
  | { kind: "read_page"; address: string }
  | { kind: "open_page"; plan: OpenPagePlan }
  | { kind: "click"; plan: ClickPlan }
  | { kind: "fill"; plan: FillPlan }
  | { kind: "press_key"; plan: PressKeyPlan }
  | { kind: "fallback" };

export type ApprovalChange = "added" | "removed";

/**
 * Names are apart from the text around them, so that they cannot pass for it. A `name` is in words,
 * `table` names a table of the user's data, and `code` is exactly what is used, such as an address.
 */
export type Inline = ReadonlyArray<
  string | { readonly name: string } | { readonly table: string } | { readonly code: string }
>;

export type ApprovalValue = { name: string; value: Inline; change?: ApprovalChange | undefined };

export type DiffPiece = { text: string; change?: ApprovalChange | undefined };

/** Only text that stays the same is folded. */
export type DiffPart = { pieces: DiffPiece[]; isFolded: boolean };

export type ApprovalBlock =
  | { type: "text"; text: Inline; change?: ApprovalChange | undefined }
  | { type: "warning"; text: Inline }
  /** Can be folded, and keeps its lines. */
  | {
      type: "long";
      title: string | null;
      text: string;
      isCode: boolean;
      /** Not folded, because the user has to read all of it. */
      isWhole?: boolean;
      change?: ApprovalChange | undefined;
    }
  /** A long text that changes, with what goes and what comes in place. */
  | { type: "diff"; title: string | null; parts: DiffPart[]; isCode: boolean }
  | { type: "values"; title: string | null; values: ApprovalValue[] };
