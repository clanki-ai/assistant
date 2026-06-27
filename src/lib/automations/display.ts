import type {
  AutomationDefinition,
  AutomationRunStatus,
  AutomationStep,
  AutomationTriggerType,
  FilterClause,
  OntologyEvent,
} from "./types.ts";
import { automationDefinitionSchema, ontologyEventSchema } from "./types.ts";

const TRIGGER_LABELS: Record<AutomationTriggerType, string> = {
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

export function formatTriggerLabel(type: AutomationTriggerType): string {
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

export function formatTriggerSummary(trigger: AutomationDefinition["trigger"]): string {
  const base = `${formatTriggerLabel(trigger.type)} in ${trigger.entity}`;
  const filters = trigger.filter?.all;
  if (!filters || filters.length === 0) {
    return base;
  }

  return `${base} when ${filters.map(formatFilterClause).join(" and ")}`;
}

const STEP_TYPE_LABELS: Record<AutomationStep["type"], string> = {
  run_agent: "Run agent",
  insert_row: "Insert row",
  update_row: "Update row",
  upsert_row: "Upsert row",
  webhook: "Webhook",
};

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
