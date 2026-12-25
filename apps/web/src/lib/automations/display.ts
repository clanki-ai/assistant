import {
  ontologyEventSchema,
  type OntologyEvent,
  type OntologyEventType,
} from "#/lib/ontology/types.ts";

import type {
  AutomationDefinition,
  AutomationRunStatus,
  AutomationStep,
  FilterClause,
  StepCondition,
} from "./types.ts";
import { automationDefinitionSchema } from "./types.ts";

const TRIGGER_LABELS: Record<OntologyEventType, string> = {
  "row.created": "Row created",
  "row.updated": "Row updated",
  "row.deleted": "Row deleted",
};

export function asAutomationDefinition(value: unknown): AutomationDefinition {
  return automationDefinitionSchema.parse(value);
}

export function asOntologyEvent(value: unknown): OntologyEvent {
  return ontologyEventSchema.parse(value);
}

export function formatTriggerLabel(type: OntologyEventType): string {
  return TRIGGER_LABELS[type];
}

export function formatFilterClause(clause: FilterClause): string {
  const value =
    clause.value === undefined
      ? ""
      : clause.op === "is_null" || clause.op === "is_not_null"
        ? ""
        : ` ${JSON.stringify(clause.value)}`;

  return `${clause.field} ${clause.op}${value}`.trim();
}

const STEP_TYPE_LABELS: Record<AutomationStep["type"], string> = {
  run_agent: "Run agent",
  insert_row: "Insert row",
  update_row: "Update row",
  upsert_row: "Upsert row",
  webhook: "Webhook",
};

export type StepVisualStyle = {
  label: string;
  iconClassName: string;
  accentClassName: string;
};

export const STEP_VISUAL_STYLES: Record<AutomationStep["type"], StepVisualStyle> = {
  run_agent: {
    label: "Run agent",
    iconClassName: "bg-violet-500/15 text-violet-700 ring-violet-500/25 dark:text-violet-300",
    accentClassName: "text-violet-700 dark:text-violet-300",
  },
  insert_row: {
    label: "Insert row",
    iconClassName: "bg-emerald-500/15 text-emerald-700 ring-emerald-500/25 dark:text-emerald-300",
    accentClassName: "text-emerald-700 dark:text-emerald-300",
  },
  update_row: {
    label: "Update row",
    iconClassName: "bg-amber-500/15 text-amber-800 ring-amber-500/25 dark:text-amber-300",
    accentClassName: "text-amber-800 dark:text-amber-300",
  },
  upsert_row: {
    label: "Upsert row",
    iconClassName: "bg-sky-500/15 text-sky-700 ring-sky-500/25 dark:text-sky-300",
    accentClassName: "text-sky-700 dark:text-sky-300",
  },
  webhook: {
    label: "Webhook",
    iconClassName: "bg-rose-500/15 text-rose-700 ring-rose-500/25 dark:text-rose-300",
    accentClassName: "text-rose-700 dark:text-rose-300",
  },
};

export type StepFieldMapping = {
  field: string;
  value: string;
};

export type StepFieldMappingGroup = {
  title: string;
  mappings: StepFieldMapping[];
};

function formatMappingValue(value: string | boolean | number | null): string {
  if (typeof value === "string") {
    return value;
  }
  return JSON.stringify(value);
}

function toFieldMappings(
  values: Record<string, string | boolean | number | null>,
): StepFieldMapping[] {
  return Object.entries(values).map(([field, value]) => ({
    field,
    value: formatMappingValue(value),
  }));
}

export function formatWhenCondition(when: StepCondition): string {
  const valuePart = when.value !== undefined ? ` ${JSON.stringify(when.value)}` : "";
  return `${when.path} ${when.op}${valuePart}`;
}

export function getStepFieldMappingGroups(step: AutomationStep): StepFieldMappingGroup[] {
  switch (step.type) {
    case "insert_row":
      return [{ title: "Set values", mappings: toFieldMappings(step.values) }];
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

function formatValueMap(values: Record<string, string | boolean | number | null>): string {
  const entries = Object.entries(values);
  if (entries.length === 0) {
    return "—";
  }

  return entries.map(([field, value]) => `${field} = ${JSON.stringify(value)}`).join(", ");
}

export function formatStepTypeLabel(step: AutomationStep): string {
  return STEP_TYPE_LABELS[step.type];
}

export function formatAgentContextSummary(
  context: Extract<AutomationStep, { type: "run_agent" }>["context"],
): string | null {
  if (context.length === 0) {
    return null;
  }

  return context
    .map((item) => {
      if (item.source === "path") {
        const fields = item.fields?.length ? ` [${item.fields.join(", ")}]` : "";
        return `${item.label ?? item.path}${fields}`;
      }

      const fields = item.fields?.length ? ` [${item.fields.join(", ")}]` : "";
      return `${item.label ?? `${item.entity}#${item.rowId}`}${fields}`;
    })
    .join("; ");
}

export function formatStepSummary(step: AutomationStep): string {
  switch (step.type) {
    case "run_agent":
      return formatStepTypeLabel(step);
    case "insert_row":
    case "update_row":
    case "upsert_row":
      return `${formatStepTypeLabel(step)} → ${step.entity}`;
    case "webhook":
      return `${formatStepTypeLabel(step)} (${step.method})`;
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

export function formatStepDetailLines(step: AutomationStep): string[] {
  switch (step.type) {
    case "run_agent":
      return step.tools && step.tools.length > 0
        ? [`Tools: ${step.tools.join(", ")}`]
        : step.outputSchema
          ? [`Output: ${Object.keys(step.outputSchema).join(", ")}`]
          : [];
    case "insert_row":
      return [`Values: ${formatValueMap(step.values)}`];
    case "update_row":
      return [
        `Row id: ${typeof step.rowId === "number" ? step.rowId : step.rowId}`,
        `Values: ${formatValueMap(step.values)}`,
      ];
    case "upsert_row":
      return [
        `Match on: ${formatValueMap(step.matchOn)}`,
        `Values: ${formatValueMap(step.values)}`,
      ];
    case "webhook":
      return [`URL: ${step.url}`];
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

export function formatRunStatusLabel(status: AutomationRunStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
