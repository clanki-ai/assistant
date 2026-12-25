import { z } from "zod";

import { jsonRecordSchema } from "#/lib/zod/json.ts";
import {
  identifierSchema,
  ontologyEventTypeSchema,
  rowValueSchema,
  type OntologyEvent,
} from "#/lib/ontology/types.ts";

export const filterOpSchema = z.enum([
  "eq",
  "neq",
  "contains",
  "starts_with",
  "ends_with",
  "gt",
  "gte",
  "lt",
  "lte",
  "is_null",
  "is_not_null",
]);

export const filterClauseSchema = z.object({
  field: z.string().min(1),
  op: filterOpSchema,
  value: rowValueSchema.optional(),
});

export const filterSchema = z.object({
  all: z.array(filterClauseSchema).optional(),
});

export const stepConditionSchema = z.object({
  path: z.string().min(1),
  op: z.enum(["eq", "neq", "truthy", "falsy"]).default("eq"),
  value: rowValueSchema.optional(),
});

const automationStepBaseSchema = z.object({
  key: z
    .string()
    .regex(/^[a-z][a-z0-9_-]*$/, "Step key must be lowercase alphanumeric with _ or -"),
  when: stepConditionSchema.optional(),
});

const agentContextFieldSelectionSchema = z.object({
  fields: z.array(z.string().min(1)).optional(),
  exclude: z.array(z.string().min(1)).optional(),
  label: z.string().min(1).optional(),
});

export const agentContextItemSchema = z.discriminatedUnion("source", [
  agentContextFieldSelectionSchema.extend({
    source: z.literal("path"),
    path: z
      .string()
      .min(1)
      .regex(
        /^(trigger(\.[a-zA-Z0-9_]+)*|steps\.[a-z][a-z0-9_-]*(\.[a-zA-Z0-9_]+)*)$/,
        "Path must start with trigger. or steps.<stepKey>",
      ),
  }),
  agentContextFieldSelectionSchema.extend({
    source: z.literal("entity_row"),
    entity: identifierSchema,
    rowId: z.union([z.number().int().positive(), z.string().min(1)]),
  }),
]);

export const runAgentStepSchema = automationStepBaseSchema
  .extend({
    type: z.literal("run_agent"),
    prompt: z.string().min(1),
    context: z.array(agentContextItemSchema).default([]),
    outputSchema: jsonRecordSchema.optional(),
    tools: z.array(z.string().min(1)).optional(),
    maxIterations: z.number().int().positive().max(20).optional(),
  })
  .refine(
    (step) =>
      step.outputSchema !== undefined || (step.tools !== undefined && step.tools.length > 0),
    "run_agent requires outputSchema and/or tools",
  );

export const insertRowStepSchema = automationStepBaseSchema.extend({
  type: z.literal("insert_row"),
  entity: identifierSchema,
  values: z.record(z.string(), z.union([z.string(), rowValueSchema])),
});

export const updateRowStepSchema = automationStepBaseSchema.extend({
  type: z.literal("update_row"),
  entity: identifierSchema,
  rowId: z.union([z.number().int().positive(), z.string().min(1)]),
  values: z.record(z.string(), z.union([z.string(), rowValueSchema])),
});

export const upsertRowStepSchema = automationStepBaseSchema.extend({
  type: z.literal("upsert_row"),
  entity: identifierSchema,
  matchOn: z.record(z.string(), z.union([z.string(), rowValueSchema])),
  values: z.record(z.string(), z.union([z.string(), rowValueSchema])),
});

export const webhookStepSchema = automationStepBaseSchema.extend({
  type: z.literal("webhook"),
  url: z.string().url(),
  method: z.enum(["POST", "PUT", "PATCH"]).optional().default("POST"),
  headers: z.record(z.string(), z.string()).optional(),
});

export const automationStepSchema = z.discriminatedUnion("type", [
  runAgentStepSchema,
  insertRowStepSchema,
  updateRowStepSchema,
  upsertRowStepSchema,
  webhookStepSchema,
]);

export const automationDefinitionSchema = z.object({
  version: z.literal(1),
  trigger: z.object({
    type: ontologyEventTypeSchema,
    entity: identifierSchema,
    filter: filterSchema.optional(),
  }),
  steps: z.array(automationStepSchema).min(1),
});

export const createAutomationSchema = z.object({
  name: z.string().trim().min(1).max(120),
  description: z.string().trim().max(2000).optional(),
  enabled: z.boolean().optional().default(true),
  definition: automationDefinitionSchema,
});

const updateAutomationFieldsSchema = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  enabled: z.boolean().optional(),
  definition: automationDefinitionSchema.optional(),
});

export const updateAutomationSchema = updateAutomationFieldsSchema.refine(
  (value) => Object.keys(value).length > 0,
  "At least one field is required",
);

export const automationIdSchema = z.object({
  id: z.number().int().positive(),
});

export const updateAutomationToolSchema = updateAutomationFieldsSchema
  .extend({
    id: z.number().int().positive(),
  })
  .refine(
    (value) =>
      value.name !== undefined ||
      value.description !== undefined ||
      value.enabled !== undefined ||
      value.definition !== undefined,
    "At least one field besides id is required",
  );

export const automationRunStatusSchema = z.enum([
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
]);

export type FilterClause = z.infer<typeof filterClauseSchema>;
export type FilterDSL = z.infer<typeof filterSchema>;
export type StepCondition = z.infer<typeof stepConditionSchema>;
export type AgentContextItem = z.infer<typeof agentContextItemSchema>;
export type AutomationStep = z.infer<typeof automationStepSchema>;
export type AutomationDefinition = z.infer<typeof automationDefinitionSchema>;
export type CreateAutomationInput = z.infer<typeof createAutomationSchema>;
export type UpdateAutomationInput = z.infer<typeof updateAutomationSchema>;
export type AutomationRunStatus = z.infer<typeof automationRunStatusSchema>;

export type AutomationRecord = {
  id: number;
  userId: string;
  name: string;
  description: string | null;
  enabled: boolean;
  definition: AutomationDefinition;
  createdAt: Date;
  updatedAt: Date;
};

export type AutomationRunRecord = {
  id: number;
  automationId: number;
  eventId: string;
  workflowInstanceId: string | null;
  status: AutomationRunStatus;
  definitionSnapshot: AutomationDefinition;
  triggerSnapshot: OntologyEvent;
  stepResults: Record<string, unknown> | null;
  error: string | null;
  startedAt: Date | null;
  finishedAt: Date | null;
};

export type RunContext = {
  trigger: OntologyEvent;
  steps: Record<string, unknown>;
};

export const automationRecordSchema = z.object({
  id: z.number(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  enabled: z.boolean(),
  definition: automationDefinitionSchema,
  createdAt: z.coerce.date(),
  updatedAt: z.coerce.date(),
});
