import type { OntologyEventType } from "@clanki/contracts/ontology/types";

import type {
  AutomationRunStatus,
  AutomationStep,
  FilterClause,
  StepCondition,
} from "@clanki/contracts/automations/types";

export const TRIGGER_LABELS: Record<OntologyEventType, string> = {
  "row.created": "Row created",
  "row.updated": "Row updated",
  "row.deleted": "Row deleted",
};

export function formatFilterClause(clause: FilterClause): string {
  const hasValue =
    clause.value !== undefined && clause.op !== "is_null" && clause.op !== "is_not_null";
  return `${clause.field} ${clause.op}${hasValue ? ` ${JSON.stringify(clause.value)}` : ""}`;
}

type StepVisualStyle = {
  iconClassName: string;
  accentClassName: string;
};

export const STEP_VISUAL_STYLES: Record<AutomationStep["type"], StepVisualStyle> = {
  run_agent: {
    iconClassName: "bg-violet-500/15 text-violet-700 ring-violet-500/25 dark:text-violet-300",
    accentClassName: "text-violet-700 dark:text-violet-300",
  },
  insert_row: {
    iconClassName: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
    accentClassName: "text-emerald-700 dark:text-emerald-300",
  },
  update_row: {
    iconClassName: "bg-amber-500/15 text-amber-800 ring-amber-500/25 dark:text-amber-300",
    accentClassName: "text-amber-800 dark:text-amber-300",
  },
  upsert_row: {
    iconClassName: "bg-sky-500/15 text-sky-700 ring-sky-500/25 dark:text-sky-300",
    accentClassName: "text-sky-700 dark:text-sky-300",
  },
  webhook: {
    iconClassName: "bg-rose-500/15 text-rose-700 ring-rose-500/25 dark:text-rose-300",
    accentClassName: "text-rose-700 dark:text-rose-300",
  },
};

type StepFieldMapping = {
  field: string;
  value: string;
};

export type StepFieldMappingGroup = {
  title: string;
  mappings: StepFieldMapping[];
};

function toFieldMappings(
  values: Record<string, string | boolean | number | null>,
): StepFieldMapping[] {
  return Object.entries(values).map(([field, value]) => ({
    field,
    value: typeof value === "string" ? value : JSON.stringify(value),
  }));
}

export function formatWhenCondition(when: StepCondition): string {
  const valuePart = when.value === undefined ? "" : ` ${JSON.stringify(when.value)}`;
  return `${when.path} ${when.op}${valuePart}`;
}

export function getStepFieldMappingGroups(step: AutomationStep): StepFieldMappingGroup[] {
  switch (step.type) {
    case "insert_row":
    case "update_row":
      return [{ title: "Set values", mappings: toFieldMappings(step.values) }];
    case "upsert_row":
      return [
        { title: "Match on", mappings: toFieldMappings(step.matchOn) },
        { title: "Set values", mappings: toFieldMappings(step.values) },
      ];
    default:
      return [];
  }
}

export function formatAgentContextSummary(
  context: Extract<AutomationStep, { type: "run_agent" }>["context"],
): string {
  return context
    .map((item) => {
      const name = item.source === "path" ? item.path : `${item.entity}#${item.rowId}`;
      const fields = item.fields && item.fields.length > 0 ? ` [${item.fields.join(", ")}]` : "";
      return `${item.label ?? name}${fields}`;
    })
    .join("; ");
}

export function formatRunStatusLabel(status: AutomationRunStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
