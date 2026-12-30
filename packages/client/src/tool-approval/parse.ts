import * as Schema from "effect/Schema";

import { deleteAppSchema, saveAppSchema } from "@clanki/contracts/apps/types";
import {
  automationIdSchema,
  createAutomationToolSchema,
  updateAutomationToolSchema,
} from "@clanki/contracts/automations/types";
import { READ_PAGE_TOOL, readPageSchema } from "@clanki/contracts/chats/read-page";
import {
  addEventPlanSchema,
  changeEventPlanSchema,
  deleteEventPlanSchema,
  ICLOUD_PREFIX,
} from "@clanki/contracts/integrations/icloud-events";
import {
  changeColumnTypeSchema,
  createEntitySchema,
  createLinkSchema,
  updateEntitySchema,
} from "@clanki/contracts/ontology/types";
import { parseOrNull } from "@clanki/contracts/parse";

import type { ToolApprovalDetails } from "./types.ts";

/** Chats still have calls from before an app had a list of tables. */
const pastSaveAppSchema = Schema.Struct({
  ...saveAppSchema.fields,
  tables: Schema.optionalKey(saveAppSchema.fields.tables),
});

function parseKnownTool(toolName: string, input: unknown): ToolApprovalDetails | null {
  switch (toolName) {
    case "create_entity": {
      const parsed = parseOrNull(createEntitySchema, input);
      return parsed && { kind: "create_entity", ...parsed };
    }
    case "modify_entity": {
      const parsed = parseOrNull(updateEntitySchema, input);
      return parsed && { kind: "modify_entity", ...parsed };
    }
    case "change_column_type": {
      const parsed = parseOrNull(changeColumnTypeSchema, input);
      return parsed && { kind: "change_column_type", ...parsed };
    }
    case "create_link": {
      const parsed = parseOrNull(createLinkSchema, input);
      return parsed && { kind: "create_link", ...parsed };
    }
    case "create_automation": {
      const parsed = parseOrNull(createAutomationToolSchema, input);
      return parsed && { kind: "create_automation", input: parsed };
    }
    case "update_automation": {
      const parsed = parseOrNull(updateAutomationToolSchema, input);
      return parsed && { kind: "update_automation", input: parsed };
    }
    case "delete_automation": {
      const parsed = parseOrNull(automationIdSchema, input);
      return parsed && { kind: "delete_automation", input: parsed };
    }
    case "save_app": {
      const parsed = parseOrNull(pastSaveAppSchema, input);
      return parsed && { kind: "save_app", input: parsed };
    }
    case "delete_app": {
      const parsed = parseOrNull(deleteAppSchema, input);
      return parsed && { kind: "delete_app", input: parsed };
    }
    case `${ICLOUD_PREFIX}__add_event`: {
      const plan = parseOrNull(addEventPlanSchema, input);
      return plan && { kind: "add_event", plan };
    }
    case `${ICLOUD_PREFIX}__change_event`: {
      const plan = parseOrNull(changeEventPlanSchema, input);
      return plan && { kind: "change_event", plan };
    }
    case `${ICLOUD_PREFIX}__delete_event`: {
      const plan = parseOrNull(deleteEventPlanSchema, input);
      return plan && { kind: "delete_event", plan };
    }
    case READ_PAGE_TOOL: {
      const parsed = parseOrNull(readPageSchema, input);
      return parsed && { kind: "read_page", ...parsed };
    }
    default:
      return null;
  }
}

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  return parseKnownTool(toolName, input) ?? { kind: "fallback" };
}
