import * as Schema from "effect/Schema";

import { jsonRecordSchema } from "../parse.ts";
import {
  identifierSchema,
  ontologyEventSchema,
  ontologyEventTypeSchema,
  rowValueSchema,
  type OntologyEvent,
} from "../ontology/types.ts";
import {
  nonEmptyStringSchema,
  positiveIntSchema,
  recordOf,
  strictStruct,
  trimmed,
  unionBy,
  urlSchema,
  withDefault,
} from "../schema.ts";

const filterOpSchema = Schema.Literals([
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

// These refuse other keys. Leaving one out can mean that a filter is gone, and that everything matches.
const filterClauseSchema = strictStruct({
  field: nonEmptyStringSchema,
  op: filterOpSchema,
  value: Schema.optionalKey(rowValueSchema),
});

const filterSchema = strictStruct({
  all: Schema.optionalKey(Schema.Array(filterClauseSchema)),
});

const stepConditionSchema = Schema.Struct({
  path: nonEmptyStringSchema,
  op: withDefault(Schema.Literals(["eq", "neq", "truthy", "falsy"]), "eq"),
  value: Schema.optionalKey(rowValueSchema),
});

const stepFields = {
  key: Schema.String.check(
    Schema.isPattern(/^[a-z][a-z0-9_-]*$/u, {
      message: "Step key must be lowercase alphanumeric with _ or -",
    }),
  ),
  when: Schema.optionalKey(stepConditionSchema),
};

const rowIdReferenceSchema = Schema.Union([positiveIntSchema, nonEmptyStringSchema]);

const templatedValuesSchema = recordOf(rowValueSchema);

const fieldSelectionFields = {
  fields: Schema.optionalKey(Schema.Array(nonEmptyStringSchema)),
  exclude: Schema.optionalKey(Schema.Array(nonEmptyStringSchema)),
  label: Schema.optionalKey(nonEmptyStringSchema),
};

const agentContextItemSchema = unionBy("source", [
  Schema.Struct({
    ...fieldSelectionFields,
    source: Schema.Literal("path"),
    path: nonEmptyStringSchema.check(
      Schema.isPattern(/^(trigger(\.[a-zA-Z0-9_]+)*|steps\.[a-z][a-z0-9_-]*(\.[a-zA-Z0-9_]+)*)$/u, {
        message: "Path must start with trigger. or steps.<stepKey>",
      }),
    ),
  }),
  Schema.Struct({
    ...fieldSelectionFields,
    source: Schema.Literal("entity_row"),
    entity: identifierSchema,
    rowId: rowIdReferenceSchema,
  }),
]);

const runAgentStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("run_agent"),
  prompt: nonEmptyStringSchema,
  context: withDefault(Schema.Array(agentContextItemSchema), []),
  outputSchema: Schema.optionalKey(jsonRecordSchema),
  tools: Schema.optionalKey(Schema.Array(nonEmptyStringSchema)),
  maxIterations: Schema.optionalKey(
    Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 20 })),
  ),
}).check(
  Schema.makeFilter(
    (step) =>
      step.outputSchema !== undefined ||
      (step.tools !== undefined && step.tools.length > 0) ||
      "run_agent requires outputSchema and/or tools",
  ),
);

const insertRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("insert_row"),
  entity: identifierSchema,
  values: templatedValuesSchema,
});

const updateRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("update_row"),
  entity: identifierSchema,
  rowId: rowIdReferenceSchema,
  values: templatedValuesSchema,
});

const upsertRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("upsert_row"),
  entity: identifierSchema,
  matchOn: templatedValuesSchema,
  values: templatedValuesSchema,
});

const webhookStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("webhook"),
  url: urlSchema,
  method: withDefault(Schema.Literals(["POST", "PUT", "PATCH"]), "POST"),
  headers: Schema.optionalKey(recordOf(Schema.String)),
});

/** @internal Exported for its tests. */
export const automationStepSchema = unionBy("type", [
  runAgentStepSchema,
  insertRowStepSchema,
  updateRowStepSchema,
  upsertRowStepSchema,
  webhookStepSchema,
]);

export const automationDefinitionSchema = strictStruct({
  version: Schema.Literal(1),
  trigger: strictStruct({
    type: ontologyEventTypeSchema,
    entity: identifierSchema,
    filter: Schema.optionalKey(filterSchema),
  }),
  steps: Schema.Array(automationStepSchema).check(Schema.isMinLength(1)),
});

const nameSchema = trimmed({ minLength: 1, maxLength: 120 });
const descriptionSchema = trimmed({ maxLength: 2000 });

export const createAutomationSchema = Schema.Struct({
  name: nameSchema,
  description: Schema.optionalKey(descriptionSchema),
  enabled: withDefault(Schema.Boolean, true),
  definition: automationDefinitionSchema,
});

const updateFields = {
  name: Schema.optionalKey(nameSchema),
  description: Schema.optionalKey(Schema.NullOr(descriptionSchema)),
  enabled: Schema.optionalKey(Schema.Boolean),
  definition: Schema.optionalKey(automationDefinitionSchema),
};

export const updateAutomationSchema = Schema.Struct(updateFields).check(
  Schema.makeFilter((value) => Object.keys(value).length > 0 || "At least one field is required"),
);

export const automationIdSchema = Schema.Struct({ id: positiveIntSchema });

export const updateAutomationToolSchema = Schema.Struct({
  ...updateFields,
  ...automationIdSchema.fields,
}).check(
  Schema.makeFilter(
    (value) => Object.keys(value).length > 1 || "At least one field besides id is required",
  ),
);

const automationRunStatusSchema = Schema.Literals([
  "pending",
  "running",
  "success",
  "failed",
  "skipped",
]);

export type FilterClause = typeof filterClauseSchema.Type;
export type FilterDSL = typeof filterSchema.Type;
export type StepCondition = typeof stepConditionSchema.Type;
export type AgentContextItem = typeof agentContextItemSchema.Type;
export type AutomationStep = typeof automationStepSchema.Type;
export type AutomationDefinition = typeof automationDefinitionSchema.Type;
export type CreateAutomationInput = typeof createAutomationSchema.Type;
export type UpdateAutomationInput = typeof updateAutomationSchema.Type;
export type AutomationRunStatus = typeof automationRunStatusSchema.Type;

export const automationRunRecordSchema = Schema.Struct({
  id: Schema.Finite,
  automationId: Schema.Finite,
  eventId: Schema.String,
  workflowInstanceId: Schema.NullOr(Schema.String),
  status: automationRunStatusSchema,
  definitionSnapshot: automationDefinitionSchema,
  triggerSnapshot: ontologyEventSchema,
  stepResults: Schema.NullOr(jsonRecordSchema),
  error: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.DateFromString),
  finishedAt: Schema.NullOr(Schema.DateFromString),
});

export type AutomationRunRecord = typeof automationRunRecordSchema.Type;

export type RunContext = {
  trigger: OntologyEvent;
  steps: Record<string, unknown>;
};

export const automationRecordSchema = Schema.Struct({
  id: Schema.Finite,
  userId: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  definition: automationDefinitionSchema,
  createdAt: Schema.DateFromString,
  updatedAt: Schema.DateFromString,
});

export type AutomationRecord = typeof automationRecordSchema.Type;
