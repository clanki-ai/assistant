import { isObject } from "effect/Predicate";

import { describeCron } from "../../automations/schedule.ts";
import { listInputValues } from "../../automations/tool-input.ts";
import type {
  AgentContextItem,
  AutomationDefinition,
  AutomationStep,
  FilterClause,
  StepCondition,
} from "../../automations/types.ts";
import type { McpServerRecord } from "../../integrations/mcp.ts";
import type { RowValues } from "../../ontology/types.ts";

import type { ApprovalBlock, ApprovalChange, ApprovalValue, Inline } from "./types.ts";

export type ApprovalStep = {
  id: string;
  /** Null for the trigger. */
  number: number | null;
  title: Inline;
  blocks: ApprovalBlock[];
  change?: ApprovalChange;
};

export type KnownServer = Pick<McpServerRecord, "id" | "name" | "host">;

/** Without an entity, a schedule starts the automation. */
type Scope = {
  entity: string | null;
  stepKeys: string[];
  servers: readonly KnownServer[];
};

const SCHEDULE_PATHS: Record<string, string> = {
  "trigger.scheduledAt": "the time in the schedule",
  "trigger.previousAt": "the time of the previous run",
};

const TEMPLATE = /\{\{([^}]+)\}\}/g;

function describePath(path: string, { entity, stepKeys }: Scope): Inline {
  const [root, second = "", ...rest] = path.split(".");
  if (root === "trigger" && entity === null) {
    return [SCHEDULE_PATHS[path] ?? { code: path }];
  }
  if (path === "trigger.rowId") {
    return [`the id of the ${entity}`];
  }
  if (root === "trigger" && second === "row") {
    return rest.length === 0
      ? [`the whole ${entity}`]
      : [{ code: rest.join(".") }, ` of the ${entity}`];
  }
  const step = stepKeys.indexOf(second) + 1;
  if (root === "steps" && step > 0) {
    return rest.length === 0
      ? [`the result of step ${step}`]
      : [{ code: rest.join(".") }, ` from step ${step}`];
  }
  return [{ code: path }];
}

/** Text is in quotes, so that it cannot pass for a reference. */
function describeValue(value: RowValues[string] | undefined, scope: Scope): Inline {
  if (value === null || value === undefined || value === "") {
    return ["empty"];
  }
  if (typeof value !== "string") {
    return [String(value)];
  }
  const pieces: Array<string | { code: string }> = [];
  let end = 0;
  for (const { 0: template, 1: path = "", index } of value.matchAll(TEMPLATE)) {
    if (index > end) {
      pieces.push(`“${value.slice(end, index)}”`, " + ");
    }
    pieces.push(...describePath(path.trim(), scope), " + ");
    end = index + template.length;
  }
  return end < value.length ? [...pieces, `“${value.slice(end)}”`] : pieces.slice(0, -1);
}

const describeLiteral = (value: RowValues[string] | undefined) =>
  typeof value === "string" ? `“${value}”` : String(value ?? "empty");

const describeValues = (values: RowValues, scope: Scope): ApprovalValue[] =>
  Object.entries(values).map(([name, value]) => ({ name, value: describeValue(value, scope) }));

const FILTER_WORDS: Record<FilterClause["op"], string> = {
  eq: "is",
  neq: "is not",
  contains: "contains",
  starts_with: "starts with",
  ends_with: "ends with",
  gt: "is more than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  is_null: "is empty",
  is_not_null: "is not empty",
};

const describeFilter = ({ field, op, value }: FilterClause, index: number): ApprovalBlock => ({
  type: "text",
  text: [
    index === 0 ? "Only if " : "and if ",
    { code: field },
    ` ${FILTER_WORDS[op]}`,
    ...(op === "is_null" || op === "is_not_null" ? [] : [` ${describeLiteral(value)}`]),
  ],
});

function describeCondition({ path, op, value }: StepCondition, scope: Scope): ApprovalBlock {
  const test = {
    eq: `is ${describeLiteral(value)}`,
    neq: `is not ${describeLiteral(value)}`,
    truthy: "is not empty, zero or false",
    falsy: "is empty, zero or false",
  };
  return { type: "text", text: ["Only if ", ...describePath(path, scope), ` ${test[op]}`] };
}

const listNames = (names: readonly string[]): Inline =>
  names.flatMap((name, index) => (index === 0 ? [{ code: name }] : [", ", { code: name }]));

function describeContext(item: AgentContextItem, scope: Scope): ApprovalBlock {
  const source =
    item.source === "path"
      ? item.path === "trigger.row" && item.fields && scope.entity !== null
        ? [`the ${scope.entity}`]
        : describePath(item.path, scope)
      : [`the ${item.entity} with id `, ...describeValue(item.rowId, scope)];
  return {
    type: "text",
    text: [
      "Reads ",
      ...(item.fields ? [...listNames(item.fields), " of "] : []),
      ...source,
      ...(item.exclude ? [", without ", ...listNames(item.exclude)] : []),
      ...(item.label ? [`, called “${item.label}”`] : []),
    ],
  };
}

const RESERVED = new Set(["type", "properties", "required", "additionalProperties"]);

/** Null when it says more than this can show. */
function describeAnswer(name: string, property: unknown, isRequired: boolean) {
  if (!isObject(property)) {
    return null;
  }
  const { type, description, ...rest } = property as Record<string, unknown>;
  if (typeof type !== "string" || Object.keys(rest).length > 0) {
    return null;
  }
  if (description !== undefined && typeof description !== "string") {
    return null;
  }
  const value = `${type}${isRequired ? "" : ", optional"}`;
  return { name, value: [description ? `${value}: “${description}”` : value] };
}

function describeOutput(schema: Record<string, unknown>): ApprovalBlock {
  const title = "Answers with";
  const { properties, required } = schema;
  const fields = isObject(properties) ? Object.entries(properties) : [];
  const answers = fields.map(([name, property]) =>
    describeAnswer(name, property, !Array.isArray(required) || required.includes(name)),
  );
  const known = answers.filter((answer) => answer !== null);
  const isKnown =
    fields.length > 0 &&
    known.length === fields.length &&
    Object.keys(schema).every((key) => RESERVED.has(key));
  return isKnown
    ? { type: "values", title, values: known }
    : { type: "long", title, text: JSON.stringify(schema, null, 2), isCode: true };
}

/** Only plain addresses: a trick such as `https://known.com@other.com` shows no host. */
const HOST = /^https?:\/\/([a-z0-9.-]+(?::\d+)?)(?:[/?#]|$)/i;

function describeStep(
  step: AutomationStep,
  index: number,
  scope: Scope,
): Pick<ApprovalStep, "title" | "blocks"> {
  switch (step.type) {
    case "run_agent":
      return {
        title: ["Ask the AI"],
        blocks: [
          ...step.context.map((item) => describeContext(item, scope)),
          { type: "long", title: null, text: step.prompt, isCode: false },
          ...(step.tools && step.tools.length > 0
            ? [{ type: "text" as const, text: ["Can use ", ...listNames(step.tools)] }]
            : []),
          ...(step.outputSchema ? [describeOutput(step.outputSchema)] : []),
        ],
      };
    case "insert_row":
      return {
        title: ["Add a row to ", { code: step.entity }],
        blocks: [{ type: "values", title: null, values: describeValues(step.values, scope) }],
      };
    case "update_row":
      return {
        title: ["Change a row of ", { code: step.entity }],
        blocks: [
          { type: "text", text: ["The row with id ", ...describeValue(step.rowId, scope)] },
          { type: "values", title: null, values: describeValues(step.values, scope) },
        ],
      };
    case "upsert_row":
      return {
        title: ["Change a row of ", { code: step.entity }, ", or add it"],
        blocks: [
          {
            type: "values",
            title: "The row where",
            values: describeValues(step.matchOn, scope),
          },
          { type: "values", title: "Gets", values: describeValues(step.values, scope) },
        ],
      };
    case "send_notification":
      return {
        title: ["Send a notification to your phones"],
        blocks: [
          {
            type: "values",
            title: null,
            values: describeValues(
              { ...(step.title === undefined ? {} : { Title: step.title }), Message: step.message },
              scope,
            ),
          },
          {
            type: "warning",
            text: "Expo and Apple deliver this text, so they can read it.",
          },
        ],
      };
    case "webhook": {
      const host = HOST.exec(step.url)?.[1];
      return {
        title: ["Send data to ", host ? { code: host } : "a web address"],
        blocks: [
          { type: "text", text: [`${step.method} `, { code: step.url }] },
          ...(step.headers && Object.keys(step.headers).length > 0
            ? [
                {
                  type: "values" as const,
                  title: "Headers",
                  values: Object.entries(step.headers).map(([name, value]) => ({
                    name,
                    value: [`“${value}”`],
                  })),
                },
              ]
            : []),
          {
            type: "warning",
            text: `This address gets ${scope.entity === null ? "the times of the schedule" : `the whole ${scope.entity}`}${index === 0 ? "" : ", and the results of all earlier steps"}.`,
          },
        ],
      };
    }
    case "call_tool": {
      const server = scope.servers.find(({ id }) => id === step.serverId);
      const values = listInputValues(step.input).map(({ name, value }) => ({
        name,
        value: describeValue(value, scope),
      }));
      return {
        title: [
          "Use ",
          { code: step.tool },
          ...(server
            ? [" from ", { code: server.name }]
            : [" from a server that is not connected"]),
        ],
        blocks: [
          {
            type: "text",
            text: server ? ["Sends this to ", { code: server.host }] : ["Sends this"],
          },
          { type: "values", title: null, values },
          { type: "warning", text: "Clanki does not ask you before each of these calls." },
        ],
      };
    }
  }
}

const TRIGGER_WORDS = {
  "row.created": ["a new ", " is added"],
  "row.updated": ["any ", " changes"],
  "row.deleted": ["any ", " is deleted"],
} as const;

/** Continues a sentence such as "It runs". */
export function describeTrigger(trigger: AutomationDefinition["trigger"]): Inline {
  if (trigger.type === "schedule") {
    const { cron, timeZone } = trigger;
    return ["on a schedule: ", describeCron(cron) ?? { code: cron }, ", in ", { code: timeZone }];
  }
  const [before, after] = TRIGGER_WORDS[trigger.type];
  return [`when ${before}`, { code: trigger.entity }, after];
}

const startSentence = (text: Inline): Inline =>
  text.map((piece, index) =>
    index === 0 && typeof piece === "string"
      ? piece.charAt(0).toUpperCase() + piece.slice(1)
      : piece,
  );

/** Whether its steps name servers that are connected. */
export const callsTool = ({ steps }: AutomationDefinition) =>
  steps.some(({ type }) => type === "call_tool");

/** For a list, where it stands alone. */
export const summarizeTrigger = (trigger: AutomationDefinition["trigger"]): string =>
  startSentence(describeTrigger(trigger))
    .map((piece) => (typeof piece === "string" ? piece : piece.code))
    .join("");

export function describeDefinition(
  { trigger, steps }: AutomationDefinition,
  servers: readonly KnownServer[],
): ApprovalStep[] {
  const isScheduled = trigger.type === "schedule";
  const scope = {
    entity: isScheduled ? null : trigger.entity,
    stepKeys: steps.map(({ key }) => key),
    servers,
  };
  const filters = isScheduled ? [] : (trigger.filter?.all ?? []);
  return [
    {
      id: "trigger",
      number: null,
      title: startSentence(describeTrigger(trigger)),
      blocks: filters.map((clause, index) => describeFilter(clause, index)),
    },
    ...steps.map((step, index) => {
      const { title, blocks } = describeStep(step, index, scope);
      return {
        id: `step ${step.key}`,
        number: index + 1,
        title,
        blocks: [...(step.when ? [describeCondition(step.when, scope)] : []), ...blocks],
      };
    }),
  ];
}
