import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "#/lib/automations/types.ts";
import { linkColumnName } from "#/lib/ontology/ddl.ts";
import { createEntitySchema, createLinkSchema, updateEntitySchema } from "#/lib/ontology/types.ts";

import type { ApprovalToolCallPart } from "#/lib/ai/chat-tools.ts";

import type {
  CreateAutomationToolInput,
  CreateEntityToolInput,
  CreateLinkToolInput,
  DeleteAutomationToolInput,
  ModifyEntityToolInput,
  UpdateAutomationToolInput,
} from "./input-types.ts";
import type {
  CreateAutomationApprovalDetails,
  CreateEntityApprovalDetails,
  CreateLinkApprovalDetails,
  DeleteAutomationApprovalDetails,
  ModifyEntityApprovalDetails,
  ToolApprovalDetails,
  UpdateAutomationApprovalDetails,
} from "./types.ts";

export type ApprovalToolName = Extract<ApprovalToolCallPart, { name: string }>["name"];

type ToolEntry<TInput, TDetails extends Exclude<ToolApprovalDetails, { kind: "fallback" }>> = {
  schema: { safeParse: (input: unknown) => { success: true; data: TInput } | { success: false } };
  fromInput: (input: TInput) => TDetails;
  title: (details: TDetails) => string;
  description: (details: TDetails) => string | null;
};

type ToolApprovalRegistry = {
  [K in ApprovalToolName]: ToolEntry<
    NonNullable<Extract<ApprovalToolCallPart, { name: K }>["input"]>,
    Extract<ToolApprovalDetails, { kind: K }>
  >;
};

function createEntityFromInput(input: CreateEntityToolInput): CreateEntityApprovalDetails {
  return {
    kind: "create_entity",
    name: input.name,
    columns: (input.columns ?? []).map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
    })),
  };
}

function modifyEntityFromInput(input: ModifyEntityToolInput): ModifyEntityApprovalDetails {
  return {
    kind: "modify_entity",
    name: input.name,
    addColumns: input.addColumns.map((column) => ({
      name: column.name,
      type: column.type,
      required: column.required ?? false,
    })),
  };
}

function createLinkFromInput(input: CreateLinkToolInput): CreateLinkApprovalDetails {
  return {
    kind: "create_link",
    source: input.source,
    target: input.target,
    linkName: input.linkName,
    columnName: linkColumnName(input.linkName),
    required: input.required ?? false,
  };
}

function createAutomationFromInput(
  input: CreateAutomationToolInput,
): CreateAutomationApprovalDetails {
  return {
    kind: "create_automation",
    name: input.name,
    enabled: input.enabled ?? true,
    triggerType: input.definition.trigger.type,
    triggerEntity: input.definition.trigger.entity,
    stepCount: input.definition.steps.length,
    input,
  };
}

function updateAutomationFromInput(
  input: UpdateAutomationToolInput,
): UpdateAutomationApprovalDetails {
  return {
    kind: "update_automation",
    id: input.id,
    input,
  };
}

function deleteAutomationFromInput(
  input: DeleteAutomationToolInput,
): DeleteAutomationApprovalDetails {
  return {
    kind: "delete_automation",
    id: input.id,
    input,
  };
}

export const toolApprovalRegistry: ToolApprovalRegistry = {
  create_entity: {
    schema: createEntitySchema,
    fromInput: createEntityFromInput,
    title: (details: CreateEntityApprovalDetails) => `Create entity “${details.name}”?`,
    description: () => "Registers a new ontology table with an auto-generated id column.",
  },
  modify_entity: {
    schema: updateEntitySchema,
    fromInput: modifyEntityFromInput,
    title: (details: ModifyEntityApprovalDetails) => `Add columns to “${details.name}”?`,
    description: () => "Adds new columns to an existing entity table.",
  },
  create_link: {
    schema: createLinkSchema,
    fromInput: createLinkFromInput,
    title: (details: CreateLinkApprovalDetails) => `Create link on “${details.source}”?`,
    description: (details: CreateLinkApprovalDetails) =>
      `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`,
  },
  create_automation: {
    schema: createAutomationSchema,
    fromInput: createAutomationFromInput,
    title: (details: CreateAutomationApprovalDetails) => `Create automation “${details.name}”?`,
    description: (details: CreateAutomationApprovalDetails) => {
      const trigger = details.triggerType.replaceAll(".", " ");
      return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
    },
  },
  update_automation: {
    schema: updateAutomationToolSchema,
    fromInput: updateAutomationFromInput,
    title: (details: UpdateAutomationApprovalDetails) => `Update automation #${details.id}?`,
    description: (details: UpdateAutomationApprovalDetails) => {
      const fields = [
        details.input.name !== undefined ? "name" : null,
        details.input.description !== undefined ? "description" : null,
        details.input.enabled !== undefined ? "enabled" : null,
        details.input.definition !== undefined ? "definition" : null,
      ].filter((field): field is string => field !== null);

      if (fields.length === 0) {
        return "No changes specified";
      }

      return `Changes: ${fields.join(", ")}`;
    },
  },
  delete_automation: {
    schema: automationIdSchema,
    fromInput: deleteAutomationFromInput,
    title: (details: DeleteAutomationApprovalDetails) => `Delete automation #${details.id}?`,
    description: () => "This permanently removes the automation and cannot be undone.",
  },
};

export function isApprovalToolName(toolName: string): toolName is ApprovalToolName {
  return toolName in toolApprovalRegistry;
}

function assertNever(value: never): never {
  throw new Error(`Unhandled approval tool: ${String(value)}`);
}

export function parseApprovalDetailsForTool(
  toolName: ApprovalToolName,
  input: unknown,
): ToolApprovalDetails | null {
  switch (toolName) {
    case "create_entity": {
      const parsed = toolApprovalRegistry.create_entity.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.create_entity.fromInput(parsed.data) : null;
    }
    case "modify_entity": {
      const parsed = toolApprovalRegistry.modify_entity.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.modify_entity.fromInput(parsed.data) : null;
    }
    case "create_link": {
      const parsed = toolApprovalRegistry.create_link.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.create_link.fromInput(parsed.data) : null;
    }
    case "create_automation": {
      const parsed = toolApprovalRegistry.create_automation.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.create_automation.fromInput(parsed.data) : null;
    }
    case "update_automation": {
      const parsed = toolApprovalRegistry.update_automation.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.update_automation.fromInput(parsed.data) : null;
    }
    case "delete_automation": {
      const parsed = toolApprovalRegistry.delete_automation.schema.safeParse(input);
      return parsed.success ? toolApprovalRegistry.delete_automation.fromInput(parsed.data) : null;
    }
    default:
      return assertNever(toolName);
  }
}

export function approvalTitleForDetails(toolName: string, details: ToolApprovalDetails): string {
  if (details.kind === "fallback") {
    return `Approve ${toolName.replaceAll("_", " ")}?`;
  }

  switch (details.kind) {
    case "create_entity":
      return toolApprovalRegistry.create_entity.title(details);
    case "modify_entity":
      return toolApprovalRegistry.modify_entity.title(details);
    case "create_link":
      return toolApprovalRegistry.create_link.title(details);
    case "create_automation":
      return toolApprovalRegistry.create_automation.title(details);
    case "update_automation":
      return toolApprovalRegistry.update_automation.title(details);
    case "delete_automation":
      return toolApprovalRegistry.delete_automation.title(details);
    default:
      return assertNever(details);
  }
}

export function approvalDescriptionForDetails(details: ToolApprovalDetails): string | null {
  if (details.kind === "fallback") {
    return null;
  }

  switch (details.kind) {
    case "create_entity":
      return toolApprovalRegistry.create_entity.description(details);
    case "modify_entity":
      return toolApprovalRegistry.modify_entity.description(details);
    case "create_link":
      return toolApprovalRegistry.create_link.description(details);
    case "create_automation":
      return toolApprovalRegistry.create_automation.description(details);
    case "update_automation":
      return toolApprovalRegistry.update_automation.description(details);
    case "delete_automation":
      return toolApprovalRegistry.delete_automation.description(details);
    default:
      return assertNever(details);
  }
}
