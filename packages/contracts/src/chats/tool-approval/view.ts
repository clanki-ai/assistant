import type { AutomationRecord, CreateAutomationToolInput } from "../../automations/types.ts";
import type { EntityColumn } from "../../ontology/types.ts";
import type { ToolCallPart } from "../types.ts";

import {
  type ApprovalStep,
  callsTool,
  describeDefinition,
  describeTrigger,
  type KnownServer,
} from "./automation.ts";
import { compareSteps } from "./compare.ts";
import { countHidden, toReadableName } from "./text.ts";
import type { ApprovalBlock, ApprovalChange, Inline, ToolApprovalDetails } from "./types.ts";

export type ApprovalView = {
  /** Whose tool it is, unless it is Clanki's own. Then the blocks are only for who wants to look. */
  server: string | null;
  title: string;
  summary: Inline;
  /** The new columns without a description, in words. */
  names: string[];
  warnings: string[];
  steps: ApprovalStep[];
  /** What belongs to no step. */
  blocks: ApprovalBlock[];
  /** Folded, because it only says the same in more precise terms. */
  technical: ApprovalBlock[];
  approveLabel: string;
  isDestructive: boolean;
  /** For a call that takes long: what happens while it runs. */
  progress: string | null;
  /** The app that the user can open now. */
  openApp: string | null;
};

const EMPTY = {
  server: null,
  summary: [],
  names: [],
  warnings: [],
  steps: [],
  blocks: [],
  technical: [],
  approveLabel: "Approve",
  isDestructive: false,
  progress: null,
  openApp: null,
};
const RUNS_ALONE = "Runs by itself from now on, without asking again.";

/** Whether the card compares with, or names, an automation that exists. */
export const needsAutomation = ({ kind }: ToolApprovalDetails) =>
  kind === "update_automation" || kind === "delete_automation";

/** Whether the card names servers that are connected. */
export const needsServers = (details: ToolApprovalDetails, current: AutomationRecord | null) =>
  (details.kind === "create_automation" || details.kind === "update_automation") &&
  [details.input.definition, current?.definition].some(
    (definition) => definition !== undefined && callsTool(definition),
  );

const status = (isEnabled: boolean) => (isEnabled ? "on" : "off");

const quoteBlock = (title: string, text: string, change?: ApprovalChange): ApprovalBlock => ({
  type: "long",
  title,
  text,
  isCode: false,
  change,
});

const quoteName = (name: string) => `“${toReadableName(name)}”`;

const describeColumns = (entity: string, columns: readonly EntityColumn[]) => ({
  names: columns
    .filter(({ description }) => description === undefined)
    .map(({ name }) => toReadableName(name)),
  technical:
    columns.length === 0
      ? []
      : [
          {
            type: "values" as const,
            title: `Columns of “${entity}”`,
            values: columns.map(({ name, type, required }) => ({
              name,
              value: [`${type}, ${required ? "required" : "optional"}`],
            })),
          },
        ],
});

/** Not folded: the AI relies on these in every chat, and so does the AI that writes apps. */
function quoteDescriptions(
  description: string | undefined,
  columns: ReadonlyArray<readonly [name: string, description: string | undefined]>,
): ApprovalBlock[] {
  const values = columns.flatMap(([name, text]) =>
    text === undefined ? [] : [{ name: toReadableName(name), value: [`“${text}”`] }],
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
      ? `Add to table ${quoteName(name)}`
      : `Describe table ${quoteName(name)} differently`,
    summary: [addsColumns ? "Each row can also store:" : "The data itself stays the same."],
    ...describeColumns(name, addColumns),
    blocks: quoteDescriptions(description, [
      ...listDescriptions(addColumns),
      ...Object.entries(columnDescriptions),
    ]),
    approveLabel: addsColumns ? "Add" : "Change",
  };
}

type Link = Extract<ToolApprovalDetails, { kind: "create_link" }>;

function describeLink({ source, target, linkName, columnName, required }: Link) {
  const role = linkName === target ? "" : `, as its ${quoteName(linkName)}`;
  return {
    title: `Link ${quoteName(source)} to ${quoteName(target)}`,
    summary: [
      `Each row in ${quoteName(source)} ${required ? "must" : "can"} point to a row in ${quoteName(target)}${role}.`,
    ],
    technical: [
      {
        type: "values" as const,
        title: `New column of “${source}”`,
        values: [
          {
            name: columnName,
            value: ["id of ", { code: target }, `, ${required ? "required" : "optional"}`],
          },
        ],
      },
    ],
  };
}

function compareDescriptions(before: string | null, after: string | null | undefined) {
  if (after === undefined || before === after) {
    return [];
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
) {
  return {
    summary: [enabled ? RUNS_ALONE : "Stays off until you turn it on."],
    steps: describeDefinition(definition, servers),
    blocks: description ? [quoteBlock("Description", description)] : [],
  };
}

type SaveApp = Extract<ToolApprovalDetails, { kind: "save_app" }>["input"];

function describeSavedApp({ action, name, brief }: SaveApp, state: ToolCallPart["state"]) {
  const isNew = action === "create";
  return {
    title: `${isNew ? "Create" : "Change"} app ${quoteName(name)}`,
    summary: [
      isNew
        ? "The AI makes a page that shows your data, from these words:"
        : "The AI makes a new version from these words, which replaces the one you have:",
    ],
    blocks: [{ type: "long" as const, title: null, text: brief, isCode: false, isWhole: true }],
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
    ...compareValue("Name", current ? `“${current.name}”` : undefined, name && `“${name}”`),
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
): ApprovalView {
  switch (details.kind) {
    case "create_entity":
      return {
        ...EMPTY,
        title: `Create table ${quoteName(details.name)}`,
        summary: [
          details.columns.length > 0 ? "Each row can store:" : "It starts without any columns.",
        ],
        ...describeColumns(details.name, details.columns),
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
        title: `Create automation “${details.input.name}”`,
        ...describeCreation(details.input, servers),
      };
    case "update_automation":
      return {
        ...EMPTY,
        title: `Change automation ${current ? `“${current.name}”` : `#${details.input.id}`}`,
        // Once it ran, there is nothing left to compare with.
        ...describeUpdate(details.input, isWaiting ? current : null, servers),
      };
    case "delete_automation":
      return {
        ...EMPTY,
        title: `Delete automation ${current ? `“${current.name}”` : `#${details.input.id}`}`,
        summary: [
          ...(current ? ["It runs ", ...describeTrigger(current.definition.trigger), ". "] : []),
          "This cannot be undone.",
        ],
        approveLabel: "Delete",
        isDestructive: true,
      };
    case "save_app":
      return { ...EMPTY, ...describeSavedApp(details.input, state) };
    case "delete_app":
      return {
        ...EMPTY,
        title: `Delete app ${quoteName(details.input.name)}`,
        summary: ["This cannot be undone. The data that it shows stays."],
        approveLabel: "Delete",
        isDestructive: true,
      };
    case "fallback": {
      const text = JSON.stringify(input ?? null, null, 2);
      return origin
        ? {
            ...EMPTY,
            server: origin.server,
            title: origin.description ?? `Use “${origin.tool}”`,
            blocks: [{ type: "long", title: null, text: `${origin.tool}\n${text}`, isCode: true }],
          }
        : {
            ...EMPTY,
            title: `Run ${name.replaceAll("_", " ")}`,
            blocks: [{ type: "long", title: null, text, isCode: true }],
          };
    }
  }
}

/** Shows everything that decides what runs, the same on every device. */
export function getApprovalView(
  call: ToolCallPart,
  details: ToolApprovalDetails,
  current: AutomationRecord | null,
  servers: readonly KnownServer[],
): ApprovalView {
  const isWaiting = call.state === "waiting";
  const view = describe(call, details, current, servers, isWaiting);
  const hidden = countHidden(call.input);
  return {
    ...view,
    warnings: [
      ...(isWaiting && needsAutomation(details) && !current
        ? ["This automation does not exist any more."]
        : []),
      ...(hidden > 0
        ? [
            `This has ${hidden === 1 ? "a character" : `${hidden} characters`} that you normally cannot see.`,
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
  return kind === "fallback" ? null : DECISIONS[state];
}
