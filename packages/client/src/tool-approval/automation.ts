import { isObject } from "effect/Predicate";

import { listInputValues } from "@clanki/contracts/automations/tool-input";
import type {
  AgentContextItem,
  AutomationDefinition,
  AutomationStep,
  CallToolStep,
  FilterClause,
  FilterDSL,
  StepCondition,
  UseWebsiteStep,
} from "@clanki/contracts/automations/types";
import { getPageHost, READ_PAGE_TOOL } from "@clanki/contracts/chats/read-page";
import { isDay, parseMoment, parseRelativeDay } from "@clanki/contracts/dates";
import { BROWSER_SERVICE, readRowColumn } from "@clanki/contracts/integrations/browser";
import { ICLOUD_SERVICE } from "@clanki/contracts/integrations/icloud-events";
import type { McpServerRecord } from "@clanki/contracts/integrations/mcp";
import type { RowValues } from "@clanki/contracts/ontology/types";

import { describeCron, describeSimpleCron } from "./schedule.ts";
import { toClearName } from "./text.ts";
import type { ApprovalBlock, ApprovalChange, ApprovalValue, Inline } from "./types.ts";

/** The part that says for which items it runs. */
export const FOR_EACH_ID = "for each";

export type ApprovalStep = {
  id: string;
  /** Null for the trigger, and for the items that it runs for. */
  number: number | null;
  title: Inline;
  blocks: ApprovalBlock[];
  /** Whether it sends data to others or acts there, which the user must see before approving. */
  isOutside: boolean;
  change?: ApprovalChange;
};

export type KnownServer = Pick<McpServerRecord, "id" | "name" | "host">;

type Scope = {
  /** Of the item that starts it. Null for a schedule. */
  startEntity: string | null;
  /** Of the items that it runs for, one by one. */
  eachEntity: string | null;
  steps: readonly AutomationStep[];
  servers: readonly KnownServer[];
};

const SCHEDULE_PATHS: Record<string, string> = {
  trigger: "the times of the schedule",
  "trigger.scheduledAt": "the time in the schedule",
  "trigger.previousAt": "the time of the previous run",
};

const EVENT_PATHS: Record<string, string> = {
  trigger: "everything about what started it",
  "trigger.entity": "the name of the table",
  "trigger.type": "what happened to the item",
  "trigger.occurredAt": "the time when it happened",
  "each.entity": "the name of the table",
};

const TEMPLATE = /\{\{([^}]+)\}\}/g;
const ONLY_TEMPLATE = /^\{\{([^}]+)\}\}$/;

const nameOf = (name: string) => ({ name: toClearName(name) });
export const tableOf = (name: string) => ({ table: toClearName(name) });
const nameInside = (keys: readonly string[]) => ({
  name: keys.map((key) => toClearName(key)).join(" › "),
});

const ROW_STEPS = new Set<AutomationStep["type"]>(["insert_row", "update_row", "upsert_row"]);

/** Where these steps keep what they got back. */
const ANSWERS: Partial<Record<AutomationStep["type"], string>> = {
  webhook: "body",
  call_tool: "output",
};

function findStep(path: string, { steps }: Scope) {
  const [root, key, ...inside] = path.split(".");
  const index = root === "steps" ? steps.findIndex((step) => step.key === key) : -1;
  const step = steps[index];
  return step && { step, number: index + 1, inside };
}

function describePath(path: string, scope: Scope): Inline {
  const [root, second = "", ...rest] = path.split(".");
  if (root === "trigger" || root === "each") {
    const entity = root === "each" ? scope.eachEntity : scope.startEntity;
    const known = (entity === null ? SCHEDULE_PATHS : EVENT_PATHS)[path];
    if (known !== undefined) {
      return [known];
    }
    if (entity === null || (second !== "row" && second !== "rowId")) {
      return [
        nameInside([second, ...rest]),
        root === "each" ? " of what it runs for" : " of what started it",
      ];
    }
    if (second === "rowId" || rest.join(".") === "id") {
      return ["the number of the ", tableOf(entity), " item"];
    }
    return rest.length === 0
      ? ["the whole ", tableOf(entity), " item"]
      : [nameInside(rest), " of the ", tableOf(entity)];
  }
  const found = findStep(path, scope);
  if (!found) {
    return [{ code: path }];
  }
  const { step, number, inside } = found;
  if (inside.length === 0) {
    return [`the result of step ${number}`];
  }
  return ROW_STEPS.has(step.type) && inside.join(".") === "row.id"
    ? [`the number of the item from step ${number}`]
    : [
        nameInside(ANSWERS[step.type] === inside[0] ? ["answer", ...inside.slice(1)] : inside),
        ` from step ${number}`,
      ];
}

/** Text next to a reference is in quotes, so that it cannot pass for the words around that. */
function describeValue(value: RowValues[string] | undefined, scope: Scope): Inline {
  if (value === null || value === undefined || value === "") {
    return ["empty"];
  }
  if (typeof value !== "string") {
    return [describeLiteral(value)];
  }
  const pieces: Array<Inline[number]> = [];
  let end = 0;
  for (const { 0: template, 1: path = "", index } of value.matchAll(TEMPLATE)) {
    if (index > end) {
      pieces.push(`“${value.slice(end, index)}”`, " ");
    }
    pieces.push(...describePath(path.trim(), scope), " ");
    end = index + template.length;
  }
  if (pieces.length === 0) {
    return [value];
  }
  return end < value.length ? [...pieces, `“${value.slice(end)}”`] : pieces.slice(0, -1);
}

function describeLiteral(value: RowValues[string] | undefined): string {
  if (typeof value === "boolean") {
    return value ? "yes" : "no";
  }
  return typeof value === "string" ? `“${value}”` : String(value ?? "empty");
}

const describeValues = (values: RowValues, scope: Scope): ApprovalValue[] =>
  Object.entries(values).map(([name, value]) => ({
    name: toClearName(name),
    value: describeValue(value, scope),
  }));

/** Continues a word such as "Changes". */
function describeRow(entity: string, rowId: number | string, scope: Scope): Inline {
  const path = ONLY_TEMPLATE.exec(String(rowId).trim())?.[1]?.trim() ?? "";
  if (entity === scope.startEntity && (path === "trigger.rowId" || path === "trigger.row.id")) {
    return ["the item that started it"];
  }
  if (entity === scope.eachEntity && (path === "each.rowId" || path === "each.row.id")) {
    return ["the item that it runs for"];
  }
  const found = findStep(path, scope);
  if (
    found &&
    "entity" in found.step &&
    found.step.entity === entity &&
    found.inside.join(".") === "row.id"
  ) {
    return [`the item from step ${found.number}`];
  }
  return /^\d+$/.test(String(rowId))
    ? [`item #${rowId}`]
    : ["the item whose number is ", ...describeValue(rowId, scope)];
}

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

const DATE_WORDS: Partial<Record<FilterClause["op"], (day: string) => string>> = {
  eq: (day) => `is ${day}`,
  neq: (day) => `is not ${day}`,
  gt: (day) => `is after ${day}`,
  gte: (day) => `is ${day} or later`,
  lt: (day) => `is before ${day}`,
  lte: (day) => `is ${day} or earlier`,
};

const NEAR_DAYS = new Map([
  [-1, "yesterday"],
  [0, "today"],
  [1, "tomorrow"],
]);

const describeDays = (days: number) =>
  NEAR_DAYS.get(days) ?? (days < 0 ? `${-days} days ago` : `${days} days from today`);

function describeTest(op: FilterClause["op"], value: FilterClause["value"] | undefined): string {
  if (op === "is_null" || op === "is_not_null") {
    return FILTER_WORDS[op];
  }
  const toWords = DATE_WORDS[op];
  if (toWords && typeof value === "string") {
    const days = parseRelativeDay(value);
    if (days !== null || isDay(value) || parseMoment(value) !== null) {
      return toWords(days === null ? describeLiteral(value) : describeDays(days));
    }
  }
  return `${FILTER_WORDS[op]} ${describeLiteral(value)}`;
}

const describeFilter = ({ field, op, value }: FilterClause, index: number): ApprovalBlock => ({
  type: "text",
  text: [
    index === 0 ? "Only if " : "and if ",
    nameInside(field.split(".")),
    ` ${describeTest(op, value)}`,
  ],
});

const describeFilters = (filter: FilterDSL | undefined) =>
  (filter?.all ?? []).map((clause, index) => describeFilter(clause, index));

/** Whether a step gives only yes or no there, or nothing when it was skipped. */
function isYesOrNo(path: string, scope: Scope): boolean {
  const { step, inside: [field = "", ...rest] = [] } = findStep(path, scope) ?? {};
  if (!step || rest.length > 0) {
    return false;
  }
  if (step.type !== "run_agent") {
    return ["created", "updated", "skipped", "isFound"].includes(field);
  }
  const property = readFields(step.outputSchema)[field];
  return isObject(property) && "type" in property && property.type === "boolean";
}

function describeCondition({ path, op, value }: StepCondition, scope: Scope): ApprovalBlock {
  const isAnswer = isYesOrNo(path, scope);
  const test = {
    eq: describeTest("eq", value),
    neq: describeTest("neq", value),
    truthy: isAnswer ? "is yes" : "is not empty, zero or no",
    falsy: isAnswer ? "is not yes" : "is empty, zero or no",
  };
  return { type: "text", text: ["Only if ", ...describePath(path, scope), ` ${test[op]}`] };
}

const listNames = (names: readonly string[]): Inline =>
  names.flatMap((name, index) => (index === 0 ? [nameOf(name)] : [", ", nameOf(name)]));

function describeContext(item: AgentContextItem, scope: Scope): ApprovalBlock {
  const rowEntity =
    item.source === "path" && item.fields
      ? { "trigger.row": scope.startEntity, "each.row": scope.eachEntity }[item.path]
      : null;
  const source =
    item.source === "path"
      ? rowEntity
        ? ["the ", tableOf(rowEntity)]
        : describePath(item.path, scope)
      : [...describeRow(item.entity, item.rowId, scope), " in ", tableOf(item.entity)];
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

/** Whether others can get what an earlier step answered. */
const sendsAnswers = (step: AutomationStep) =>
  step.type === "webhook" ||
  (step.type === "call_tool" &&
    // The calendar is of the user, and no answer of a step can be in the address of a page.
    step.serverId !== ICLOUD_SERVICE.id &&
    step.serverId !== BROWSER_SERVICE.id);

function describeLookups(
  tables: readonly string[],
  index: number,
  { steps }: Scope,
): ApprovalBlock[] {
  const receiver = steps.findIndex((step, other) => other > index && sendsAnswers(step));
  return [
    {
      type: "text",
      text: [
        "Can look up everything in ",
        ...tables.flatMap((table, place) => [...(place > 0 ? [", "] : []), tableOf(table)]),
      ],
    },
    ...(receiver === -1
      ? []
      : [
          {
            type: "warning" as const,
            text: [`What it finds there can be in what step ${receiver + 1} sends.`],
          },
        ]),
  ];
}

/** For a text that is shown as it is, and not in words. */
const describeTemplates = (text: string, scope: Scope) =>
  [...new Set(text.match(TEMPLATE))].map((template) => ({
    type: "text" as const,
    text: [{ code: template }, " becomes ", ...describePath(template.slice(2, -2).trim(), scope)],
  }));

const RESERVED = new Set(["type", "properties", "required", "additionalProperties"]);

/** The fields of an answer. The schema can also be only those, without anything around them. */
const readFields = (schema: Record<string, unknown>): Record<string, unknown> =>
  isObject(schema.properties)
    ? { ...schema.properties }
    : Object.fromEntries(
        Object.entries(schema).filter(([key, value]) => !RESERVED.has(key) || isObject(value)),
      );

const TYPE_WORDS: Record<string, string> = {
  string: "text",
  number: "a number",
  integer: "a whole number",
  boolean: "yes or no",
};

/** Null when it says more than words can show. */
function describeFields(
  schema: Record<string, unknown>,
  parents: readonly string[],
): ApprovalValue[] | null {
  const { required } = schema;
  const fields = Object.entries(readFields(schema));
  const values = fields.map(([name, field]) =>
    describeField(field, [...parents, name], !Array.isArray(required) || required.includes(name)),
  );
  const known = values.filter((value) => value !== null);
  return fields.length > 0 && known.length === fields.length ? known.flat() : null;
}

function describeField(
  field: unknown,
  path: readonly string[],
  isRequired: boolean,
): ApprovalValue[] | null {
  if (!isObject(field)) {
    return null;
  }
  const { type: types, description, ...rest } = field as Record<string, unknown>;
  const listed: unknown[] = Array.isArray(types) ? types : [types];
  const [type, ...otherTypes] = listed.filter((one) => one !== "null");
  if ((description !== undefined && typeof description !== "string") || otherTypes.length > 0) {
    return null;
  }
  const isOptional = !isRequired || listed.includes("null");
  const ending = `${isOptional ? ", can be missing" : ""}${description ? `: ${description}` : ""}`;
  const { name } = nameInside(path);
  const { items, enum: choices, ...others } = rest;

  if (type === "object" && Object.keys(rest).every((key) => RESERVED.has(key))) {
    const { additionalProperties: isOpen = false } = rest;
    const inside = isOpen === false ? describeFields(rest, path) : null;
    return inside && [{ name, value: [`several values${ending}`] }, ...inside];
  }
  if (type === "array" && Object.keys(rest).every((key) => key === "items")) {
    const inside = items === undefined ? [] : describeField(items, [...path, "each"], true);
    return inside && [{ name, value: [`a list${ending}`] }, ...inside];
  }
  if (Object.keys(others).length > 0 || items !== undefined || typeof type !== "string") {
    return null;
  }
  if (choices !== undefined) {
    return type === "string" &&
      Array.isArray(choices) &&
      choices.every((choice) => typeof choice === "string")
      ? [{ name, value: [`one of ${choices.map((choice) => `“${choice}”`).join(", ")}${ending}`] }]
      : null;
  }
  const words = Object.hasOwn(TYPE_WORDS, type) ? TYPE_WORDS[type] : undefined;
  return words === undefined ? null : [{ name, value: [`${words}${ending}`] }];
}

function describeOutput(schema: Record<string, unknown>): ApprovalBlock {
  const title = "Answers with";
  const isKnown =
    !isObject(schema.properties) || Object.keys(schema).every((key) => RESERVED.has(key));
  const values = isKnown ? describeFields(schema, []) : null;
  return values
    ? { type: "values", title, values }
    : { type: "long", title, text: JSON.stringify(schema, null, 2), isCode: true };
}

/** Only plain addresses: a trick such as `https://known.com@other.com` shows no host. */
const HOST = /^https?:\/\/([a-z0-9.-]+(?::\d+)?)(?:[/?#]|$)/i;

const METHOD_WORDS = {
  POST: "Sends it to ",
  PUT: "Sends it to replace what is at ",
  PATCH: "Sends it to change what is at ",
};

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
          ...(step.tables ? describeLookups(step.tables, index, scope) : []),
          { type: "long", title: "Instructions", text: step.prompt, isCode: false },
          describeOutput(step.outputSchema),
        ],
      };
    case "start_task":
      return {
        title: ["Start a background task"],
        blocks: [
          { type: "long", title: "Instructions", text: step.brief, isCode: false, isWhole: true },
          ...describeTemplates(step.brief, scope),
          { type: "text", text: ["Reports to you in the chat"] },
        ],
      };
    case "insert_row":
      return {
        title: ["Add an item to ", tableOf(step.entity)],
        blocks: [{ type: "values", title: null, values: describeValues(step.values, scope) }],
      };
    case "update_row":
      return {
        title: ["Change an item in ", tableOf(step.entity)],
        blocks: [
          { type: "text", text: ["Changes ", ...describeRow(step.entity, step.rowId, scope)] },
          { type: "values", title: null, values: describeValues(step.values, scope) },
        ],
      };
    case "upsert_row":
      return {
        title: ["Change an item in ", tableOf(step.entity), ", or add it"],
        blocks: [
          {
            type: "values",
            title: "The item where",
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
            values: [
              ...(step.title === undefined
                ? []
                : [{ name: "Title", value: describeValue(step.title, scope) }]),
              { name: "Message", value: describeValue(step.message, scope) },
            ],
          },
          {
            type: "warning",
            text: ["Expo and Apple deliver this text, so they can read it."],
          },
        ],
      };
    case "webhook": {
      const item = scope.startEntity ?? scope.eachEntity;
      const host = HOST.exec(step.url)?.[1];
      return {
        title: ["Send data to ", host ? { code: host } : "a web address"],
        blocks: [
          { type: "text", text: [METHOD_WORDS[step.method], { code: step.url }] },
          ...(step.headers && Object.keys(step.headers).length > 0
            ? [
                {
                  type: "values" as const,
                  title: "Sent along with the data",
                  values: Object.entries(step.headers).map(([name, value]) => ({
                    name,
                    value: [value],
                  })),
                },
              ]
            : []),
          {
            type: "warning",
            text: [
              "This address gets ",
              ...(item === null
                ? ["the times of the schedule"]
                : ["the whole ", tableOf(item), " item"]),
              index === 0 ? "." : ", and the results of all earlier steps.",
            ],
          },
        ],
      };
    }
    case "use_website":
      return describeWebsiteStep(step, scope);
    case "call_tool": {
      if (step.serverId === ICLOUD_SERVICE.id) {
        return describeCalendarStep(step, scope);
      }
      if (step.serverId === BROWSER_SERVICE.id && step.tool === READ_PAGE_TOOL) {
        return describePageStep(step, scope);
      }
      const server = scope.servers.find(({ id }) => id === step.serverId);
      const values = listInputValues(step.input).map(({ name, value }) => ({
        ...nameInside(name.split(".")),
        value: describeValue(value, scope),
      }));
      return {
        title: [
          "Use ",
          nameOf(step.tool),
          ...(server
            ? [" from ", { name: server.name }]
            : [" from a service that is not connected"]),
        ],
        blocks: [
          {
            type: "text",
            text: server ? ["Sends this to ", { code: server.host }] : ["Sends this"],
          },
          { type: "values", title: null, values },
          { type: "warning", text: ["Clanki does not ask you before each of these calls."] },
        ],
      };
    }
  }
}

const CALENDAR_TITLES: Record<string, string> = {
  add_event: "Add an event to your iCloud calendar",
  change_event: "Change an event in your iCloud calendar",
  delete_event: "Delete an event from your iCloud calendar",
};

function describeCalendarStep(
  { tool, input }: CallToolStep,
  scope: Scope,
): Pick<ApprovalStep, "title" | "blocks"> {
  const title = CALENDAR_TITLES[tool];
  const values = listInputValues(input).map(({ name, value }) => ({
    ...nameInside(name.split(".")),
    value: describeValue(value, scope),
  }));
  return {
    title: title === undefined ? ["Use ", nameOf(tool), " from iCloud"] : [title],
    blocks: [
      { type: "values", title: null, values },
      ...(tool === "add_event"
        ? []
        : [
            {
              type: "warning" as const,
              text: [
                `When the event repeats, this ${tool === "delete_event" ? "deletes" : "changes"} all its times.`,
              ],
            },
          ]),
      { type: "warning", text: ["Clanki does not ask you before each of these."] },
    ],
  };
}

function describePageStep(
  { input }: CallToolStep,
  scope: Scope,
): Pick<ApprovalStep, "title" | "blocks"> {
  const { address } = input;
  const rowPath = typeof address === "string" ? readRowColumn(address) : null;
  if (rowPath !== null) {
    return {
      title: ["Open the web page in ", ...describePath(rowPath, scope)],
      blocks: [
        {
          type: "warning",
          text: ["Clanki opens whatever address is there, each time, without asking you."],
        },
      ],
    };
  }
  return {
    title:
      typeof address === "string"
        ? ["Open a web page on ", { code: getPageHost(address) }]
        : ["Open a web page"],
    blocks: [
      ...listInputValues(input).map(({ value }) => ({
        type: "long" as const,
        title: null,
        text: String(value),
        isCode: true,
        isWhole: true,
      })),
      { type: "warning", text: ["Clanki opens this page each time without asking you."] },
    ],
  };
}

function describeWebsiteStep(
  { address, goal, values }: UseWebsiteStep,
  scope: Scope,
): Pick<ApprovalStep, "title" | "blocks"> {
  const rowPath = readRowColumn(address);
  const typed = describeValues(values, scope);
  return {
    title: [
      "Look something up ",
      ...(typed.length === 0 ? [] : ["with ", ...listNames(Object.keys(values)), " "]),
      "on ",
      ...(rowPath === null
        ? [{ code: getPageHost(address) }]
        : ["the website in ", ...describePath(rowPath, scope)]),
    ],
    blocks: [
      ...(rowPath === null
        ? [{ type: "long" as const, title: null, text: address, isCode: true, isWhole: true }]
        : []),
      { type: "long", title: "What to look up", text: goal, isCode: false, isWhole: true },
      typed.length === 0
        ? { type: "text", text: ["Types nothing there"] }
        : { type: "values", title: "The only things it may type there", values: typed },
      {
        type: "warning",
        text: ["An AI clicks around there each time without asking you. It sees no other data."],
      },
    ],
  };
}

const TRIGGER_WORDS = {
  "row.created": ["when something is added to ", ""],
  "row.updated": ["when something in ", " changes"],
  "row.deleted": ["when something is deleted from ", ""],
} as const;

/** Only the city, because "Europe/Amsterdam" is a name for computers. */
function describeTimeZone(timeZone: string): Inline {
  const city = /^[A-Za-z]+\/(?:[A-Za-z_]+\/)?([A-Za-z_-]+)$/.exec(timeZone)?.[1];
  return city === undefined ? ["in ", { code: timeZone }] : [`${city.replaceAll("_", " ")} time`];
}

/** Continues a sentence such as "It runs". */
function describeTrigger(trigger: AutomationDefinition["trigger"]): Inline {
  if (trigger.type === "schedule") {
    const { cron, timeZone } = trigger;
    const simple = describeSimpleCron(cron);
    return [
      ...(simple === null ? ["on a schedule: ", describeCron(cron) ?? { code: cron }] : [simple]),
      ", ",
      ...describeTimeZone(timeZone),
    ];
  }
  const [before, after] = TRIGGER_WORDS[trigger.type];
  return [before, tableOf(trigger.entity), ...(after === "" ? [] : [after])];
}

/** Whether its steps name servers that are connected. */
export const callsTool = ({ steps }: AutomationDefinition) =>
  steps.some(({ type }) => type === "call_tool");

/** Continues such a sentence too, and says for which items it runs. */
export const describeStart = ({ trigger, forEach }: AutomationDefinition): Inline => [
  ...describeTrigger(trigger),
  ...(forEach ? [", for each ", tableOf(forEach.entity)] : []),
];

/** For a list, where it stands alone. */
export const summarizeStart = (definition: AutomationDefinition): Inline =>
  describeStart(definition).map((piece, index) =>
    index === 0 && typeof piece === "string"
      ? piece.charAt(0).toUpperCase() + piece.slice(1)
      : piece,
  );

const getScope = (
  { trigger, forEach, steps }: AutomationDefinition,
  servers: readonly KnownServer[],
): Scope => ({
  startEntity: trigger.type === "schedule" ? null : trigger.entity,
  eachEntity: forEach?.entity ?? null,
  steps,
  servers,
});

export function describeDefinition(
  definition: AutomationDefinition,
  servers: readonly KnownServer[],
): ApprovalStep[] {
  const { trigger, forEach, steps } = definition;
  const scope = getScope(definition, servers);
  return [
    {
      id: "trigger",
      number: null,
      title: ["Starts ", ...describeTrigger(trigger)],
      blocks: trigger.type === "schedule" ? [] : describeFilters(trigger.filter),
      isOutside: false,
    },
    ...(forEach
      ? [
          {
            id: FOR_EACH_ID,
            number: null,
            title: ["Runs once for each ", tableOf(forEach.entity)],
            blocks: describeFilters(forEach.filter),
            isOutside: false,
          },
        ]
      : []),
    ...steps.map((step, index) => {
      const { title, blocks } = describeStep(step, index, scope);
      return {
        id: `step ${step.key}`,
        number: index + 1,
        title,
        blocks: [...(step.when ? [describeCondition(step.when, scope)] : []), ...blocks],
        isOutside: ["webhook", "call_tool", "use_website"].includes(step.type),
      };
    }),
  ];
}
