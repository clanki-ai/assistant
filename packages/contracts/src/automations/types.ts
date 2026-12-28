import * as Schema from "effect/Schema";

import { jsonRecordSchema } from "../parse.ts";
import { taskBriefSchema } from "../chats/tasks.ts";
import { modelChoiceSchema } from "../providers/model.ts";
import {
  identifierSchema,
  ontologyEventSchema,
  ontologyEventTypeSchema,
  rowValueSchema,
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

// Strict, because without a filter that was left out silently, everything would match.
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
}).annotate({ identifier: "Condition" });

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
}).check(
  Schema.makeFilter(
    (step) =>
      step.outputSchema !== undefined ||
      (step.tools !== undefined && step.tools.length > 0) ||
      "run_agent requires outputSchema",
  ),
);

/** Its report goes to the thread, so later steps get nothing of it. */
const startTaskStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("start_task"),
  brief: taskBriefSchema,
});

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

const sendNotificationStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("send_notification"),
  title: Schema.optionalKey(nonEmptyStringSchema),
  message: nonEmptyStringSchema,
});

const callToolStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("call_tool"),
  /** Not the name, which the user can change and give to another server. */
  serverId: nonEmptyStringSchema,
  /** As the server calls it. */
  tool: nonEmptyStringSchema,
  /** Text can have templates, at any depth. */
  input: withDefault(jsonRecordSchema, {}),
});

/** @internal Exported for its tests. */
export const automationStepSchema = unionBy("type", [
  runAgentStepSchema,
  startTaskStepSchema,
  insertRowStepSchema,
  updateRowStepSchema,
  upsertRowStepSchema,
  webhookStepSchema,
  sendNotificationStepSchema,
  callToolStepSchema,
]);

const rowTriggerSchema = strictStruct({
  type: ontologyEventTypeSchema,
  entity: identifierSchema,
  filter: Schema.optionalKey(filterSchema),
});

const scheduleTriggerSchema = strictStruct({
  type: Schema.Literal("schedule"),
  /** Minute, hour, day of the month, month and day of the week. */
  cron: nonEmptyStringSchema,
  timeZone: nonEmptyStringSchema,
});

export const automationDefinitionSchema = strictStruct({
  version: Schema.Literal(1),
  trigger: Schema.Union([rowTriggerSchema, scheduleTriggerSchema]),
  steps: Schema.Array(automationStepSchema).check(Schema.isMinLength(1)),
});

const nameSchema = trimmed({ minLength: 1, maxLength: 120 });
const descriptionSchema = trimmed({ maxLength: 2000 });

const createFields = {
  name: nameSchema,
  description: Schema.optionalKey(descriptionSchema),
  enabled: withDefault(Schema.Boolean, true),
  definition: automationDefinitionSchema,
};

export const createAutomationSchema = Schema.Struct({
  ...createFields,
  modelChoice: modelChoiceSchema,
});

/** Without the model, which is that of the chat. */
export const createAutomationToolSchema = Schema.Struct(createFields);

const updateFields = {
  name: Schema.optionalKey(nameSchema),
  description: Schema.optionalKey(Schema.NullOr(descriptionSchema)),
  enabled: Schema.optionalKey(Schema.Boolean),
  definition: Schema.optionalKey(automationDefinitionSchema),
};

export const updateAutomationSchema = Schema.Struct({
  ...updateFields,
  modelChoice: Schema.optionalKey(modelChoiceSchema),
}).check(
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

const automationRunStatusSchema = Schema.Literals(["pending", "running", "success", "failed"]);

export const searchAutomationRunsSchema = Schema.Struct({
  automationId: Schema.optionalKey(positiveIntSchema),
  status: Schema.optionalKey(automationRunStatusSchema),
  limit: withDefault(Schema.Int.check(Schema.isBetween({ minimum: 1, maximum: 50 })), 10),
});

export const listAutomationRunsQuerySchema = Schema.Struct({
  limit: withDefault(
    Schema.FiniteFromString.check(Schema.isInt(), Schema.isBetween({ minimum: 1, maximum: 1000 })),
    "50",
  ),
  beforeId: Schema.optionalKey(Schema.FiniteFromString.check(Schema.isInt())),
});

export type FilterClause = typeof filterClauseSchema.Type;
export type FilterDSL = typeof filterSchema.Type;
export type StepCondition = typeof stepConditionSchema.Type;
export type AgentContextItem = typeof agentContextItemSchema.Type;
export type AutomationStep = typeof automationStepSchema.Type;
export type CallToolStep = typeof callToolStepSchema.Type;
export type AutomationDefinition = typeof automationDefinitionSchema.Type;
export type CreateAutomationInput = typeof createAutomationSchema.Type;
export type CreateAutomationToolInput = typeof createAutomationToolSchema.Type;
export type UpdateAutomationInput = typeof updateAutomationSchema.Type;
export type SearchAutomationRunsInput = typeof searchAutomationRunsSchema.Type;
export type ListAutomationRunsOptions = typeof listAutomationRunsQuerySchema.Type;
export type AutomationRunStatus = typeof automationRunStatusSchema.Type;

const scheduleEventSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  type: Schema.Literal("schedule"),
  /** The time in the schedule, which is earlier than the run when the server was not running. */
  scheduledAt: nonEmptyStringSchema,
  previousAt: Schema.NullOr(nonEmptyStringSchema),
});

export const triggerEventSchema = Schema.Union([ontologyEventSchema, scheduleEventSchema]);

export type ScheduleTrigger = typeof scheduleTriggerSchema.Type;
export type ScheduleEvent = typeof scheduleEventSchema.Type;
export type TriggerEvent = typeof triggerEventSchema.Type;

/** Names the row and leaves out what it held, because that can be a whole mail. */
const runTriggerSchema = Schema.Union([
  Schema.Struct({
    type: ontologyEventTypeSchema,
    entity: identifierSchema,
    rowId: positiveIntSchema,
  }),
  Schema.Struct({ type: Schema.Literal("schedule"), scheduledAt: nonEmptyStringSchema }),
]);

export type RunTrigger = typeof runTriggerSchema.Type;

export const automationRunSummarySchema = Schema.Struct({
  id: Schema.Finite,
  status: automationRunStatusSchema,
  trigger: runTriggerSchema,
  error: Schema.NullOr(Schema.String),
  startedAt: Schema.NullOr(Schema.DateFromString),
  finishedAt: Schema.NullOr(Schema.DateFromString),
});

export type AutomationRunSummary = typeof automationRunSummarySchema.Type;

export type RunContext = {
  trigger: TriggerEvent;
  steps: Record<string, unknown>;
};

export const automationRecordSchema = Schema.Struct({
  id: Schema.Finite,
  userId: Schema.String,
  name: Schema.String,
  description: Schema.NullOr(Schema.String),
  enabled: Schema.Boolean,
  definition: automationDefinitionSchema,
  /** For the steps that ask the AI. */
  modelChoice: modelChoiceSchema,
  /** Null when the automation is disabled or has no schedule. */
  nextRunAt: Schema.NullOr(Schema.DateFromString),
  createdAt: Schema.DateFromString,
  updatedAt: Schema.DateFromString,
});

export type AutomationRecord = typeof automationRecordSchema.Type;
