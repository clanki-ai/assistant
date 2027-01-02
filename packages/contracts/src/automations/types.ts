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
}).annotate({
  identifier: "Clause",
  description:
    'On a date or datetime column, eq, neq, gt, gte, lt and lte compare with a day: 2026-12-30, or relative to the day of the run, only as {{today}}, {{today+1}} or {{today-7}} in whole days. Example for today or earlier: { "field": "expected_day", "op": "lte", "value": "{{today}}" }. A datetime column compares with that whole day, or with a time such as 2026-12-30T14:05:00+01:00. On other columns gt, gte, lt and lte only compare numbers.',
});

const filterSchema = strictStruct({
  all: Schema.optionalKey(Schema.Array(filterClauseSchema)),
}).annotate({
  description:
    "Runs only for a row that matches all clauses. is_null and is_not_null need no value.",
});

const stepConditionSchema = Schema.Struct({
  path: nonEmptyStringSchema,
  op: withDefault(Schema.Literals(["eq", "neq", "truthy", "falsy"]), "eq"),
  value: Schema.optionalKey(rowValueSchema),
}).annotate({
  identifier: "Condition",
  description:
    "Skips the step when this is not met. path is what stands between the braces of a template, such as steps.classify.is_parcel. With eq and neq, value can be {{today}}, {{today+1}} or {{today-7}}, which is compared with the day of what is there.",
});

const stepFields = {
  key: Schema.String.check(
    Schema.isPattern(/^[a-z][a-z0-9_-]*$/u, {
      message: "Step key must be lowercase alphanumeric with _ or -",
    }),
  ).annotate({ description: "Unique in the automation" }),
  when: Schema.optionalKey(stepConditionSchema),
};

const rowIdReferenceSchema = Schema.Union([positiveIntSchema, nonEmptyStringSchema]).annotate({
  description: "An id, or a template such as {{trigger.rowId}} or {{each.rowId}}",
});

const templatedValuesSchema = recordOf(rowValueSchema).pipe(
  Schema.annotateEncoded({
    description:
      "By the name of the column. Text can have templates. A date column takes a day such as 2026-12-30, and a datetime column a time such as 2026-12-30T14:05:00+01:00, or without the offset in the time zone of the user. A template gives them in that form too.",
  }),
);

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
      Schema.isPattern(
        /^((trigger|each)(\.[a-zA-Z0-9_]+)*|steps\.[a-z][a-z0-9_-]*(\.[a-zA-Z0-9_]+)*)$/u,
        {
          message: "Path must start with trigger., each. or steps.<stepKey>",
        },
      ),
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
  context: withDefault(Schema.Array(agentContextItemSchema), []).pipe(
    Schema.annotateEncoded({
      description:
        'Which of the user\'s data goes into the prompt: values by their path in the trigger or earlier steps, or the row of an entity. Give only the fields that the prompt needs, never the full trigger row by default. Example: [{ "source": "path", "path": "trigger.row", "fields": ["title", "notes"] }, { "source": "entity_row", "entity": "shop", "rowId": "{{trigger.row.shop_id}}", "fields": ["name"] }]',
    }),
  ),
  tables: Schema.optionalKey(
    Schema.Array(identifierSchema).check(Schema.isMinLength(1)).annotate({
      description:
        "The names of the entities whose rows the AI may look up with SQL before it answers, such as the events of a calendar to see whether an appointment is in there already. It can read everything in them, and nothing else. The user approves them, so give only those that the prompt needs, and none when context has all. Say in the prompt what to look for. The runs of such an automation come one after another.",
    }),
  ),
  outputSchema: jsonRecordSchema.pipe(
    Schema.annotateEncoded({
      description:
        'A JSON Schema of the answer. Later steps use its fields, such as {{steps.classify.tracking_code}}. For a value that can be unknown, allow null, such as { "type": ["string", "null"] }, and say so in the prompt: an empty text is refused by a number, boolean, date or datetime column.',
    }),
  ),
}).annotate({
  description:
    "Has an LLM read, sort or write something. It sees only what context gives, and can look up rows only in tables. It changes nothing itself: later steps do that with its answer. It knows the current date and time, and sees dates in the time zone of the user, so put no date arithmetic in the prompt. It uses the model of this chat, and only the user can pick another, on the page of the automation.",
});

/** Its report goes to the thread, so later steps get nothing of it. */
const startTaskStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("start_task"),
  brief: taskBriefSchema.pipe(
    Schema.annotateEncoded({
      description:
        "The task sees nothing of this chat, so the brief stands on its own: the goal, what you know already, where to look, what to report, and what not to do. The user can read it before they approve, so write it in their language. Its only templates are {{trigger.scheduledAt}} and {{trigger.previousAt}}, which is empty on the first run, so say what to do then.",
    }),
  ),
}).annotate({
  description:
    'Only on a schedule without forEach. Starts a background task with your tools, such as searching mail and rows, and the web. It cannot open a web page: use call_tool with read_page, or use_website, for that. Its report comes to this chat, where you tell the user what matters. Use it when the work has to look things up or needs judgment, such as "every morning, tell me which mail needs me", and use run_agent only to turn data that the steps already have into fields for later steps. A change that the task wants to make waits for the approval of the user, except with a tool of a connected server that they always allow, so use it for looking and telling, and other steps to write rows. Later steps get nothing of what it found. It has the name of the automation, and its model, as with run_agent.',
});

const insertRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("insert_row"),
  entity: identifierSchema,
  values: templatedValuesSchema,
}).annotate({
  description:
    "Adds a row. Not for a table that an integration fills (managedBy in list_entities).",
});

const updateRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("update_row"),
  entity: identifierSchema,
  rowId: rowIdReferenceSchema,
  values: templatedValuesSchema,
}).annotate({
  description:
    "Changes a row. When an integration fills the table (managedBy in list_entities), only columns without isManaged.",
});

const upsertRowStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("upsert_row"),
  entity: identifierSchema,
  matchOn: templatedValuesSchema,
  values: templatedValuesSchema,
}).annotate({
  description:
    "Changes the row that has the values of matchOn, or adds one when there is none. Not for a table that an integration fills (managedBy in list_entities).",
});

const webhookStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("webhook"),
  url: urlSchema,
  method: withDefault(Schema.Literals(["POST", "PUT", "PATCH"]), "POST"),
  headers: Schema.optionalKey(recordOf(Schema.String)),
}).annotate({ description: "Sends a request to a URL." });

const sendNotificationStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("send_notification"),
  title: Schema.optionalKey(nonEmptyStringSchema),
  message: nonEmptyStringSchema,
}).annotate({
  description:
    'Notifies the user on their phones. title and message can have templates. Keep them short, and put in only what the user needs, because Expo and Apple deliver the text. Only phones with the Clanki app get it, after the user turned on "Notify this phone" in the settings of the app: tell them so. Later steps can use {{steps.<key>.phones}}, the number of phones.',
});

const callToolStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("call_tool"),
  /** Not the name, which the user can change and give to another server. */
  serverId: nonEmptyStringSchema,
  /** As the server calls it. */
  tool: nonEmptyStringSchema,
  input: withDefault(jsonRecordSchema, {}).pipe(
    Schema.annotateEncoded({
      description:
        'Must match the input schema of the tool, such as { "text": "New parcel: {{trigger.row.carrier}}" }. Templates work at any depth. A value that is only a template keeps its type, and is left out when it is empty.',
    }),
  ),
}).annotate({
  description:
    "Calls a tool of a connected server directly, without an LLM. Call get_connected_tool first for serverId, tool and the schemas. Later steps can use {{steps.<key>.output.field}} (the structured answer, or the JSON in its text; items of a list as {{steps.<key>.output.items.0.id}}) and {{steps.<key>.text}}. When the tool has no output schema, nobody knows the fields, so use run_agent on steps.<key>.text, or fields you have seen in an answer.",
});

/** The AI of this step gets nothing but what is in here, so that a page can trick it out of no more. */
const useWebsiteStepSchema = Schema.Struct({
  ...stepFields,
  type: Schema.Literal("use_website"),
  address: nonEmptyStringSchema.annotate({
    description:
      "Where it begins: the whole address as fixed text, or exactly one column of the row that starts the automation or of its forEach, such as {{each.row.tracking_link}}, with nothing before or after it.",
  }),
  goal: trimmed({ minLength: 1, maxLength: 2000 }).annotate({
    description:
      "What to look up, and when it is found, in the language of the user, who reads it before they approve. Without templates. Do not say where to click: every website is different, and the AI finds the way itself.",
  }),
  values: withDefault(recordOf(nonEmptyStringSchema), {}).pipe(
    Schema.annotateEncoded({
      description:
        'All that it may type there, by a clear name, each as fixed text or as exactly one column of the row, such as { "tracking_code": "{{each.row.tracking_code}}" }. Give only what the website needs. An empty column is left out.',
    }),
  ),
}).annotate({
  description:
    "Has an AI look something up on a website by clicking and typing, such as the status of a parcel at any carrier. It opens the address, and stops at once when the page shows the answer already. It sees only the goal, these values and the pages, and types nothing else. It has no sign-in and cannot get past a captcha. Only for looking up, never to order, book, send or change something. Later steps can use {{steps.<key>.isFound}}, {{steps.<key>.text}} (the page where it ended, for a run_agent step to read), {{steps.<key>.address}}, and {{steps.<key>.problem}}, which says why nothing was found and is empty otherwise. Nothing found is no failure of the run, so put a condition on isFound on the steps that need the page. When the user wants to hear about problems, keep the last one in a column, so that they hear it once and not every run. Each lookup asks the AI several times, so skip rows that are done in the filter of forEach, and run it a few times a day at most unless the user asks for more. When only reading one page is enough for all rows, use call_tool with read_page instead, which asks no AI.",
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
  useWebsiteStepSchema,
]);

const rowTriggerSchema = strictStruct({
  type: ontologyEventTypeSchema,
  entity: identifierSchema,
  filter: Schema.optionalKey(filterSchema),
}).annotate({
  description:
    "Runs when a row of the entity changes. Steps can use {{trigger.rowId}}, and its columns as {{trigger.row.subject}}.",
});

const scheduleTriggerSchema = strictStruct({
  type: Schema.Literal("schedule"),
  cron: nonEmptyStringSchema.annotate({
    description:
      "5 fields: minute, hour, day of the month, month, day of the week, such as 0 8 * * 1-5",
  }),
  timeZone: nonEmptyStringSchema.annotate({
    description:
      "Such as Europe/Amsterdam. Use that of the server, which create_automation names, unless the user says otherwise.",
  }),
}).annotate({
  description:
    "Runs at fixed times. Steps can use {{trigger.scheduledAt}} and {{trigger.previousAt}} (null on the first run), which are ISO times in UTC. There is no trigger.row: use forEach to do something for each row. No step but start_task can search or list rows. After the server was off or asleep, it runs once, not once for each time it missed.",
});

const forEachSchema = strictStruct({
  entity: identifierSchema,
  filter: Schema.optionalKey(
    filterSchema.annotate({
      description:
        'Rows that do not match all clauses get no run, so prefer it over a condition on a step. neq also matches an empty value. is_null and is_not_null need no value. Example: { "all": [{ "field": "status", "op": "neq", "value": "delivered" }] }',
    }),
  ),
}).annotate({
  description:
    "Only with a schedule. Runs the steps once for each row of the entity, such as every hour for each parcel that is not delivered yet. Each row gets its own run. Steps can use {{each.rowId}}, and its columns as {{each.row.status}}. trigger.previousAt is then the last time for that row.",
});

export const automationDefinitionSchema = strictStruct({
  version: Schema.Literal(1),
  trigger: Schema.Union([rowTriggerSchema, scheduleTriggerSchema]),
  forEach: Schema.optionalKey(forEachSchema),
  steps: Schema.Array(automationStepSchema).check(Schema.isMinLength(1)).annotate({
    description:
      "Run one after another. A template puts in a value of the trigger, of the row of forEach, or of an earlier step by its key: {{trigger.row.subject}}, {{each.row.status}}, {{steps.classify.tracking_code}}.",
  }),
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
export type UseWebsiteStep = typeof useWebsiteStepSchema.Type;
export type CallToolStep = typeof callToolStepSchema.Type;
export type AutomationDefinition = typeof automationDefinitionSchema.Type;
export type CreateAutomationInput = typeof createAutomationSchema.Type;
export type CreateAutomationToolInput = typeof createAutomationToolSchema.Type;
export type UpdateAutomationInput = typeof updateAutomationSchema.Type;
export type SearchAutomationRunsInput = typeof searchAutomationRunsSchema.Type;
export type ListAutomationRunsOptions = typeof listAutomationRunsQuerySchema.Type;
export type AutomationRunStatus = typeof automationRunStatusSchema.Type;

const eachSchema = Schema.Struct({
  entity: identifierSchema,
  rowId: positiveIntSchema,
  row: jsonRecordSchema,
});

const scheduleEventSchema = Schema.Struct({
  id: nonEmptyStringSchema,
  type: Schema.Literal("schedule"),
  /** The time in the schedule, which is earlier than the run when the server was not running. */
  scheduledAt: nonEmptyStringSchema,
  previousAt: Schema.NullOr(nonEmptyStringSchema),
  /** The row that the run is for. */
  each: Schema.optionalKey(eachSchema),
});

export const triggerEventSchema = Schema.Union([ontologyEventSchema, scheduleEventSchema]);

export type ForEach = typeof forEachSchema.Type;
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
  Schema.Struct({
    type: Schema.Literal("schedule"),
    scheduledAt: nonEmptyStringSchema,
    each: Schema.optionalKey(Schema.Struct({ entity: identifierSchema, rowId: positiveIntSchema })),
  }),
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
  /** The row that the run is for, when the automation has a `forEach`. */
  each?: ScheduleEvent["each"];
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
