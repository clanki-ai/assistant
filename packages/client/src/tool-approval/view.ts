import { getPageHost } from "@clanki/contracts/chats/read-page";
import type { AppIcon } from "@clanki/contracts/apps/icon";
import type { AppSummary } from "@clanki/contracts/apps/types";
import type {
  AutomationRecord,
  CreateAutomationToolInput,
} from "@clanki/contracts/automations/types";
import type { EntityColumn } from "@clanki/contracts/ontology/types";
import type { ToolCallPart } from "@clanki/contracts/chats/tool-calls";
import { toReadableName } from "@clanki/contracts/names";

import {
  type ApprovalStep,
  callsTool,
  describeDefinition,
  describeOutsideSteps,
  describeTrigger,
  type KnownServer,
  tableOf,
} from "./automation.ts";
import { describeEventChange, describeEventDeletion, describeNewEvent } from "./calendar.ts";
import { compareLong, compareSteps } from "./compare.ts";
import { countHidden, toClearName } from "./text.ts";
import type {
  ApprovalBlock,
  ApprovalChange,
  ApprovalValue,
  Inline,
  ToolApprovalDetails,
} from "./types.ts";

export type ApprovalView = {
  /** Whose tool it is, unless it is Clanki's own. Then the blocks are only for who wants to look. */
  server: string | null;
  title: Inline;
  icon: AppIcon | null;
  summary: Inline;
  /** The new columns without a description, in words. */
  names: string[];
  warnings: Inline[];
  steps: ApprovalStep[];
  /** Whether the steps are only for who wants to look, while the call waits. */
  hasFoldedSteps: boolean;
  /** What belongs to no step. */
  blocks: ApprovalBlock[];
  approveLabel: string;
  isDestructive: boolean;
  /** For a call that takes long: what happens while it runs. */
  progress: string | null;
  /** The app that the user can open now. */
  openApp: string | null;
};

const EMPTY = {
  server: null,
  icon: null,
  summary: [],
  names: [],
  warnings: [],
  steps: [],
  hasFoldedSteps: false,
  blocks: [],
  approveLabel: "Approve",
  isDestructive: false,
  progress: null,
  openApp: null,
};

/** Whether the card compares with, or names, an automation that exists. */
export const needsAutomation = ({ kind }: ToolApprovalDetails) =>
  kind === "update_automation" || kind === "delete_automation";

/** Whether the card compares with an app that exists. */
export const needsApp = (details: ToolApprovalDetails) =>
  details.kind === "save_app" && details.input.action === "change";

/** Whether the card names servers that are connected. */
export const needsServers = (details: ToolApprovalDetails, current: AutomationRecord | null) =>
  (details.kind === "create_automation" || details.kind === "update_automation") &&
  [details.input.definition, current?.definition].some(
    (definition) => definition !== undefined && callsTool(definition),
  );

const status = (isEnabled: boolean) => (isEnabled ? "on" : "off");

const quoteBlock = (title: string, text: string, change?: ApprovalChange) => ({
  type: "long" as const,
  title,
  text,
  isCode: false,
  change,
});

const quoteName = (name: string) => `“${toClearName(name)}”`;
const quoteReadable = (name: string) => `“${toReadableName(name)}”`;

const listNames = (columns: readonly EntityColumn[]) =>
  columns
    .filter(({ description }) => description === undefined)
    .map(({ name }) => toClearName(name));

/** Not folded: the AI relies on these in every chat, and so does the AI that writes apps. */
function quoteDescriptions(
  description: string | undefined,
  columns: ReadonlyArray<readonly [name: string, description: string | undefined]>,
): ApprovalBlock[] {
  const values = columns.flatMap(([name, text]) =>
    text === undefined ? [] : [{ name: toClearName(name), value: [text] }],
  );
  return [
    ...(values.length > 0 ? [{ type: "values" as const, title: null, values }] : []),
    ...(description === undefined
      ? []
      : [
          {
            type: "long" as const,
            title: "What the table holds",
            text: description,
            isCode: false,
            isWhole: true,
          },
        ]),
  ];
}

const listDescriptions = (columns: readonly EntityColumn[]) =>
  columns.map(({ name, description }) => [name, description] as const);

type ModifyEntity = Extract<ToolApprovalDetails, { kind: "modify_entity" }>;

function describeModification({ name, description, addColumns, columnDescriptions }: ModifyEntity) {
  const addsColumns = addColumns.length > 0;
  return {
    title: addsColumns
      ? ["Add to table ", tableOf(name)]
      : ["Describe table ", tableOf(name), " differently"],
    summary: [addsColumns ? "Each item can also store:" : "The data itself stays the same."],
    names: listNames(addColumns),
    blocks: quoteDescriptions(description, [
      ...listDescriptions(addColumns),
      ...Object.entries(columnDescriptions),
    ]),
    approveLabel: addsColumns ? "Add" : "Change",
  };
}

type Link = Extract<ToolApprovalDetails, { kind: "create_link" }>;

function describeLink({ source, target, linkName, required }: Link) {
  const role = linkName === target ? "" : `, as its ${quoteName(linkName)}`;
  return {
    title: ["Link ", tableOf(source), " to ", tableOf(target)],
    summary: [
      "Each item in ",
      tableOf(source),
      ` ${required ? "must" : "can"} point to an item in `,
      tableOf(target),
      `${role}.`,
    ],
  };
}

function compareDescriptions(before: string | null, after: string | null | undefined) {
  if (after === undefined || before === after) {
    return [];
  }
  if (before && after) {
    return compareLong(quoteBlock("Description", before), quoteBlock("Description", after));
  }
  return [
    ...(before ? [quoteBlock("Description", before, "removed")] : []),
    ...(after ? [quoteBlock("Description", after, "added")] : []),
  ];
}

function compareValue(name: string, before: string | undefined, after: string | undefined) {
  if (after === undefined || before === after) {
    return [];
  }
  return [
    ...(before === undefined ? [] : [{ name, value: [before], change: "removed" as const }]),
    { name, value: [after], change: "added" as const },
  ];
}

function describeCreation(
  { description, enabled, definition }: CreateAutomationToolInput,
  servers: readonly KnownServer[],
  isWaiting: boolean,
) {
  return {
    summary: [
      "Runs by itself ",
      ...describeTrigger(definition.trigger),
      enabled ? ", without asking again." : ", once you turn it on.",
    ],
    // Once decided, all steps show with their own warnings.
    warnings: isWaiting ? describeOutsideSteps(definition, servers) : [],
    steps: describeDefinition(definition, servers),
    hasFoldedSteps: true,
    blocks: description
      ? [{ type: "long" as const, title: null, text: description, isCode: false, isWhole: true }]
      : [],
    approveLabel: "Create",
  };
}

type SaveApp = Extract<ToolApprovalDetails, { kind: "save_app" }>["input"];

const listTables = (tables: readonly string[]): Inline =>
  tables.flatMap((table, index) => [...(index > 0 ? [", "] : []), tableOf(table)]);

/** What it may read, with what a change adds to that and takes from it. */
function describeReads(tables: readonly string[], current: AppSummary | null): ApprovalValue[] {
  const name = "Can read";
  const before = current?.tables ?? tables;
  const rows = [
    { name, value: listTables(tables.filter((table) => before.includes(table))) },
    {
      name,
      value: listTables(before.filter((table) => !tables.includes(table))),
      change: "removed" as const,
    },
    {
      name,
      value: listTables(tables.filter((table) => !before.includes(table))),
      change: "added" as const,
    },
  ];
  return rows.filter(({ value }) => value.length > 0);
}

function describeSavedApp(
  { action, name, brief, icon, tables }: SaveApp,
  state: ToolCallPart["state"],
  current: AppSummary | null,
) {
  const isNew = action === "create";
  return {
    title: [`${isNew ? "Create" : "Change"} app ${quoteReadable(name)}`],
    icon: icon ?? null,
    summary: [
      isNew
        ? "The AI makes a page that shows your data, from these words:"
        : "The AI makes a new version from these words, which replaces the one you have:",
    ],
    blocks: [
      { type: "long" as const, title: null, text: brief, isCode: false, isWhole: true },
      ...(tables
        ? [{ type: "values" as const, title: null, values: describeReads(tables, current) }]
        : []),
    ],
    approveLabel: isNew ? "Create" : "Change",
    progress:
      state === "running"
        ? "Making the page and checking that it is safe. This can take a few minutes."
        : null,
    openApp: state === "finished" ? name : null,
  };
}

type Update = Extract<ToolApprovalDetails, { kind: "update_automation" }>["input"];

function describeUpdate(
  { name, description, enabled, definition }: Update,
  current: AutomationRecord | null,
  servers: readonly KnownServer[],
) {
  const values = [
    ...compareValue("Name", current?.name, name),
    ...compareValue(
      "Status",
      current ? status(current.enabled) : undefined,
      enabled === undefined ? undefined : status(enabled),
    ),
  ];
  const blocks: ApprovalBlock[] = [
    ...(values.length > 0 ? [{ type: "values" as const, title: null, values }] : []),
    ...compareDescriptions(current?.description ?? null, description),
  ];
  const after = definition ? describeDefinition(definition, servers) : [];
  const steps =
    current && definition
      ? compareSteps(describeDefinition(current.definition, servers), after)
      : after;
  if (!current) {
    return { summary: [], steps, blocks };
  }
  const hasChanges = steps.length > 0 || blocks.length > 0;
  return {
    summary: [hasChanges ? "Everything else stays the same." : "This changes nothing."],
    steps,
    blocks,
  };
}

function describe(
  { name, input, origin, state }: ToolCallPart,
  details: ToolApprovalDetails,
  current: AutomationRecord | null,
  servers: readonly KnownServer[],
  isWaiting: boolean,
  app: AppSummary | null,
): ApprovalView {
  switch (details.kind) {
    case "create_entity":
      return {
        ...EMPTY,
        title: ["Create table ", tableOf(details.name)],
        summary: [
          details.columns.length > 0 ? "Each item can store:" : "It starts without any columns.",
        ],
        names: listNames(details.columns),
        blocks: quoteDescriptions(details.description, listDescriptions(details.columns)),
        approveLabel: "Create",
      };
    case "modify_entity":
      return { ...EMPTY, ...describeModification(details) };
    case "create_link":
      return { ...EMPTY, ...describeLink(details), approveLabel: "Link" };
    case "create_automation":
      return {
        ...EMPTY,
        title: [`Create automation “${details.input.name}”`],
        ...describeCreation(details.input, servers, isWaiting),
      };
    case "update_automation":
      return {
        ...EMPTY,
        title: [`Change automation ${current ? `“${current.name}”` : `#${details.input.id}`}`],
        // Once it ran, there is nothing left to compare with.
        ...describeUpdate(details.input, isWaiting ? current : null, servers),
      };
    case "delete_automation":
      return {
        ...EMPTY,
        title: [`Delete automation ${current ? `“${current.name}”` : `#${details.input.id}`}`],
        summary: [
          ...(current ? ["It runs ", ...describeTrigger(current.definition.trigger), ". "] : []),
          "This cannot be undone.",
        ],
        approveLabel: "Delete",
        isDestructive: true,
      };
    case "save_app":
      return { ...EMPTY, ...describeSavedApp(details.input, state, isWaiting ? app : null) };
    case "delete_app":
      return {
        ...EMPTY,
        title: [`Delete app ${quoteReadable(details.input.name)}`],
        summary: ["This cannot be undone. The data that it shows stays."],
        approveLabel: "Delete",
        isDestructive: true,
      };
    case "add_event":
      return { ...EMPTY, ...describeNewEvent(details.plan) };
    case "change_event":
      return { ...EMPTY, ...describeEventChange(details.plan) };
    case "delete_event":
      return { ...EMPTY, ...describeEventDeletion(details.plan), isDestructive: true };
    case "read_page":
      return {
        ...EMPTY,
        title: ["Open a page on ", { code: getPageHost(details.address) }],
        summary: [
          "The AI wrote this address itself, and the website sees all of it. Check that it holds nothing private.",
        ],
        blocks: [{ type: "long", title: null, text: details.address, isCode: true, isWhole: true }],
        approveLabel: "Open",
      };
    case "fallback": {
      const text = JSON.stringify(input ?? null, null, 2);
      return origin
        ? {
            ...EMPTY,
            server: origin.server,
            title: [origin.description ?? `Use ${quoteReadable(origin.tool)}`],
            blocks: [{ type: "long", title: null, text: `${origin.tool}\n${text}`, isCode: true }],
          }
        : {
            ...EMPTY,
            title: [`Run ${name.replaceAll("_", " ")}`],
            blocks: [{ type: "long", title: null, text, isCode: true }],
          };
    }
  }
}

/** Holds everything that decides what runs, the same on every device. */
export function getApprovalView(
  call: ToolCallPart,
  details: ToolApprovalDetails,
  current: AutomationRecord | null,
  servers: readonly KnownServer[],
  app: AppSummary | null,
): ApprovalView {
  const isWaiting = call.state === "waiting";
  const view = describe(call, details, current, servers, isWaiting, app);
  const hidden = countHidden(call.input);
  return {
    ...view,
    warnings: [
      ...view.warnings,
      ...(isWaiting && needsAutomation(details) && !current
        ? [["This automation does not exist any more."]]
        : []),
      ...(isWaiting && needsApp(details) && !app ? [["This app does not exist any more."]] : []),
      ...(hidden > 0
        ? [
            [
              `This has ${hidden === 1 ? "a character" : `${hidden} characters`} that you normally cannot see.`,
            ],
          ]
        : []),
    ],
  };
}

const DECISIONS: Record<ToolCallPart["state"], string | null> = {
  waiting: null,
  ready: "Approved",
  running: "Approved",
  finished: "Approved",
  failed: "Approved, but failed",
  denied: "Denied",
  cancelled: "Cancelled",
};

/** Null for a call that waits, or that never needed an approval. */
export function getDecision({ state }: ToolCallPart, { kind }: ToolApprovalDetails): string | null {
  // Most pages open without asking.
  return kind === "fallback" || kind === "read_page" ? null : DECISIONS[state];
}
