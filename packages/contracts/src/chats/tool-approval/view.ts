import type { AutomationRecord, CreateAutomationToolInput } from "../../automations/types.ts";
import type { ToolCallPart } from "../types.ts";

import {
  type ApprovalStep,
  callsTool,
  describeDefinition,
  describeTrigger,
  type KnownServer,
} from "./automation.ts";
import { compareSteps } from "./compare.ts";
import { countHidden } from "./text.ts";
import type { ApprovalBlock, ApprovalChange, Inline, ToolApprovalDetails } from "./types.ts";

export type ApprovalView = {
  /** Whose tool it is, unless it is Clanki's own. Then the blocks are only for who wants to look. */
  server: string | null;
  title: string;
  summary: Inline;
  warnings: string[];
  steps: ApprovalStep[];
  /** What belongs to no step. */
  blocks: ApprovalBlock[];
  isDestructive: boolean;
};

const EMPTY = {
  server: null,
  summary: [],
  warnings: [],
  steps: [],
  blocks: [],
  isDestructive: false,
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
  { name, input, origin }: ToolCallPart,
  details: ToolApprovalDetails,
  current: AutomationRecord | null,
  servers: readonly KnownServer[],
  isWaiting: boolean,
): ApprovalView {
  switch (details.kind) {
    case "create_entity":
      return {
        ...EMPTY,
        title: `Create table “${details.name}”`,
        summary: ["Adds a new table. Each row gets its own id."],
      };
    case "modify_entity":
      return {
        ...EMPTY,
        title: `Add columns to “${details.name}”`,
        summary: ["Adds new columns to an existing table."],
      };
    case "create_link":
      return {
        ...EMPTY,
        title: `Create link on “${details.source}”`,
        summary: [
          `Adds a foreign-key column “${details.columnName}” pointing to “${details.target}”.`,
        ],
      };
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
