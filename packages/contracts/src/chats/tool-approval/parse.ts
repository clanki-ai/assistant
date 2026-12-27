import { deleteAppSchema, saveAppSchema } from "../../apps/types.ts";
import {
  automationIdSchema,
  createAutomationToolSchema,
  updateAutomationToolSchema,
} from "../../automations/types.ts";
import {
  createEntitySchema,
  createLinkSchema,
  linkColumnName,
  updateEntitySchema,
} from "../../ontology/types.ts";
import { parseOrNull } from "../../parse.ts";

import type { ToolApprovalDetails } from "./types.ts";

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
    case "create_link": {
      const parsed = parseOrNull(createLinkSchema, input);
      return (
        parsed && { kind: "create_link", ...parsed, columnName: linkColumnName(parsed.linkName) }
      );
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
      const parsed = parseOrNull(saveAppSchema, input);
      return parsed && { kind: "save_app", input: parsed };
    }
    case "delete_app": {
      const parsed = parseOrNull(deleteAppSchema, input);
      return parsed && { kind: "delete_app", input: parsed };
    }
    default:
      return null;
  }
}

export function parseToolApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  return parseKnownTool(toolName, input) ?? { kind: "fallback" };
}
