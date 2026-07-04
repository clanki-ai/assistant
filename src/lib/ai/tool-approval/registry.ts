import type { z } from "zod";

import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "#/lib/automations/types.ts";
import { linkColumnName } from "#/lib/ontology/ddl.ts";
import { createEntitySchema, createLinkSchema, updateEntitySchema } from "#/lib/ontology/types.ts";

import type { ApprovalToolName } from "#/lib/ai/chat-tools.ts";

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

type ApprovalHandler<TInput, TDetails extends ToolApprovalDetails> = {
  toDetails: (input: TInput) => TDetails;
  parse: (input: unknown) => TDetails | null;
  title: (details: TDetails) => string;
  description: (details: TDetails) => string | null;
};

function defineApprovalHandler<
  TToolInput,
  TDetails extends ToolApprovalDetails,
  TParsed extends TToolInput = TToolInput,
>(
  schema: z.ZodType<TParsed>,
  toDetails: (input: TToolInput) => TDetails,
  title: (details: TDetails) => string,
  description: (details: TDetails) => string | null,
): ApprovalHandler<TToolInput, TDetails> {
  return {
    toDetails,
    parse(input: unknown) {
      const parsed = schema.safeParse(input);
      if (!parsed.success) {
        return null;
      }

      return toDetails(parsed.data);
    },
    title,
    description,
  };
}

export const approvalHandlers = {
  create_entity: defineApprovalHandler<CreateEntityToolInput, CreateEntityApprovalDetails>(
    createEntitySchema,
    (input): CreateEntityApprovalDetails => ({
      kind: "create_entity",
      name: input.name,
      columns: (input.columns ?? []).map((column) => ({
        name: column.name,
        type: column.type,
        required: column.required ?? false,
      })),
    }),
    (details) => `Create entity “${details.name}”?`,
    () => "Registers a new ontology table with an auto-generated id column.",
  ),
  modify_entity: defineApprovalHandler<ModifyEntityToolInput, ModifyEntityApprovalDetails>(
    updateEntitySchema,
    (input): ModifyEntityApprovalDetails => ({
      kind: "modify_entity",
      name: input.name,
      addColumns: input.addColumns.map((column) => ({
        name: column.name,
        type: column.type,
        required: column.required ?? false,
      })),
    }),
    (details) => `Add columns to “${details.name}”?`,
    () => "Adds new columns to an existing entity table.",
  ),
  create_link: defineApprovalHandler<CreateLinkToolInput, CreateLinkApprovalDetails>(
    createLinkSchema,
    (input): CreateLinkApprovalDetails => ({
      kind: "create_link",
      source: input.source,
      target: input.target,
      linkName: input.linkName,
      columnName: linkColumnName(input.linkName),
      required: input.required ?? false,
    }),
    (details) => `Create link on “${details.source}”?`,
    (details) =>
      `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`,
  ),
  create_automation: defineApprovalHandler<
    CreateAutomationToolInput,
    CreateAutomationApprovalDetails
  >(
    createAutomationSchema,
    (input): CreateAutomationApprovalDetails => ({
      kind: "create_automation",
      name: input.name,
      enabled: input.enabled ?? true,
      triggerType: input.definition.trigger.type,
      triggerEntity: input.definition.trigger.entity,
      stepCount: input.definition.steps.length,
      input,
    }),
    (details) => `Create automation “${details.name}”?`,
    (details) => {
      const trigger = details.triggerType.replaceAll(".", " ");
      return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
    },
  ),
  update_automation: defineApprovalHandler<
    UpdateAutomationToolInput,
    UpdateAutomationApprovalDetails
  >(
    updateAutomationToolSchema,
    (input): UpdateAutomationApprovalDetails => ({
      kind: "update_automation",
      id: input.id,
      input,
    }),
    (details) => `Update automation #${details.id}?`,
    (details) => {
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
  ),
  delete_automation: defineApprovalHandler<
    DeleteAutomationToolInput,
    DeleteAutomationApprovalDetails
  >(
    automationIdSchema,
    (input): DeleteAutomationApprovalDetails => ({
      kind: "delete_automation",
      id: input.id,
      input,
    }),
    (details) => `Delete automation #${details.id}?`,
    () => "This permanently removes the automation and cannot be undone.",
  ),
} as const;

const fallbackDetails: ToolApprovalDetails = { kind: "fallback" };

function isApprovalToolName(toolName: string): toolName is ApprovalToolName {
  return Object.hasOwn(approvalHandlers, toolName);
}

export function parseApprovalDetails(toolName: string, input: unknown): ToolApprovalDetails {
  if (!isApprovalToolName(toolName)) {
    return fallbackDetails;
  }

  return approvalHandlers[toolName].parse(input) ?? fallbackDetails;
}

export function getApprovalTitle(toolName: string, details: ToolApprovalDetails): string {
  switch (details.kind) {
    case "create_entity":
      return approvalHandlers.create_entity.title(details);
    case "modify_entity":
      return approvalHandlers.modify_entity.title(details);
    case "create_link":
      return approvalHandlers.create_link.title(details);
    case "create_automation":
      return approvalHandlers.create_automation.title(details);
    case "update_automation":
      return approvalHandlers.update_automation.title(details);
    case "delete_automation":
      return approvalHandlers.delete_automation.title(details);
    default:
      return `Approve ${toolName.replaceAll("_", " ")}?`;
  }
}

export function getApprovalDescription(details: ToolApprovalDetails): string | null {
  switch (details.kind) {
    case "create_entity":
      return approvalHandlers.create_entity.description(details);
    case "modify_entity":
      return approvalHandlers.modify_entity.description(details);
    case "create_link":
      return approvalHandlers.create_link.description(details);
    case "create_automation":
      return approvalHandlers.create_automation.description(details);
    case "update_automation":
      return approvalHandlers.update_automation.description(details);
    case "delete_automation":
      return approvalHandlers.delete_automation.description(details);
    default:
      return null;
  }
}
