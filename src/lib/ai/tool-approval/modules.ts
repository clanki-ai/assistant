import type { z } from "zod";

import {
  automationIdSchema,
  createAutomationSchema,
  updateAutomationToolSchema,
} from "#/lib/automations/types.ts";
import type { ApprovalToolName } from "#/lib/ai/chat-tools.ts";
import { linkColumnName } from "#/lib/ontology/ddl.ts";
import { createEntitySchema, createLinkSchema, updateEntitySchema } from "#/lib/ontology/types.ts";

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

type ApprovalDetailsKind = Exclude<ToolApprovalDetails["kind"], "fallback">;

type ToolApprovalModule<
  TKind extends ApprovalDetailsKind,
  TSchemaInput,
  TFromInput,
  TDetails extends Extract<ToolApprovalDetails, { kind: TKind }>,
> = {
  kind: TKind;
  schema: z.ZodType<TSchemaInput>;
  fromInput: (input: TFromInput) => TDetails;
  title: (details: TDetails) => string;
  description: (details: TDetails) => string | null;
  parse: (input: unknown) => TDetails | null;
};

function defineToolApprovalModule<
  TKind extends ApprovalDetailsKind,
  TSchemaInput extends TFromInput,
  TFromInput,
  TDetails extends Extract<ToolApprovalDetails, { kind: TKind }>,
>(
  def: Omit<ToolApprovalModule<TKind, TSchemaInput, TFromInput, TDetails>, "parse">,
): ToolApprovalModule<TKind, TSchemaInput, TFromInput, TDetails> {
  return {
    ...def,
    parse(input: unknown) {
      const parsed = def.schema.safeParse(input);
      if (!parsed.success) {
        return null;
      }

      return def.fromInput(parsed.data);
    },
  };
}

const createEntityModule = defineToolApprovalModule({
  kind: "create_entity",
  schema: createEntitySchema,
  fromInput(input: CreateEntityToolInput): CreateEntityApprovalDetails {
    return {
      kind: "create_entity",
      name: input.name,
      columns: (input.columns ?? []).map((column) => ({
        name: column.name,
        type: column.type,
        required: column.required ?? false,
      })),
    };
  },
  title(details) {
    return `Create entity “${details.name}”?`;
  },
  description() {
    return "Registers a new ontology table with an auto-generated id column.";
  },
});

const modifyEntityModule = defineToolApprovalModule({
  kind: "modify_entity",
  schema: updateEntitySchema,
  fromInput(input: ModifyEntityToolInput): ModifyEntityApprovalDetails {
    return {
      kind: "modify_entity",
      name: input.name,
      addColumns: input.addColumns.map((column) => ({
        name: column.name,
        type: column.type,
        required: column.required ?? false,
      })),
    };
  },
  title(details) {
    return `Add columns to “${details.name}”?`;
  },
  description() {
    return "Adds new columns to an existing entity table.";
  },
});

const createLinkModule = defineToolApprovalModule({
  kind: "create_link",
  schema: createLinkSchema,
  fromInput(input: CreateLinkToolInput): CreateLinkApprovalDetails {
    return {
      kind: "create_link",
      source: input.source,
      target: input.target,
      linkName: input.linkName,
      columnName: linkColumnName(input.linkName),
      required: input.required ?? false,
    };
  },
  title(details) {
    return `Create link on “${details.source}”?`;
  },
  description(details) {
    return `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`;
  },
});

const createAutomationModule = defineToolApprovalModule({
  kind: "create_automation",
  schema: createAutomationSchema,
  fromInput(input: CreateAutomationToolInput): CreateAutomationApprovalDetails {
    return {
      kind: "create_automation",
      name: input.name,
      enabled: input.enabled ?? true,
      triggerType: input.definition.trigger.type,
      triggerEntity: input.definition.trigger.entity,
      stepCount: input.definition.steps.length,
      input,
    };
  },
  title(details) {
    return `Create automation “${details.name}”?`;
  },
  description(details) {
    const trigger = details.triggerType.replaceAll(".", " ");
    return `${details.stepCount} step${details.stepCount === 1 ? "" : "s"} on ${details.triggerEntity} (${trigger})`;
  },
});

const updateAutomationModule = defineToolApprovalModule({
  kind: "update_automation",
  schema: updateAutomationToolSchema,
  fromInput(input: UpdateAutomationToolInput): UpdateAutomationApprovalDetails {
    return {
      kind: "update_automation",
      id: input.id,
      input,
    };
  },
  title(details) {
    return `Update automation #${details.id}?`;
  },
  description(details) {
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
});

const deleteAutomationModule = defineToolApprovalModule({
  kind: "delete_automation",
  schema: automationIdSchema,
  fromInput(input: DeleteAutomationToolInput): DeleteAutomationApprovalDetails {
    return {
      kind: "delete_automation",
      id: input.id,
      input,
    };
  },
  title(details) {
    return `Delete automation #${details.id}?`;
  },
  description() {
    return "This permanently removes the automation and cannot be undone.";
  },
});

export const toolApprovalModules = {
  create_entity: createEntityModule,
  modify_entity: modifyEntityModule,
  create_link: createLinkModule,
  create_automation: createAutomationModule,
  update_automation: updateAutomationModule,
  delete_automation: deleteAutomationModule,
} as const;

export function isApprovalToolName(name: string): name is ApprovalToolName {
  return name in toolApprovalModules;
}
