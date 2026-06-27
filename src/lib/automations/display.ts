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

export function formatStepSummary(step: AutomationStep): string {
  switch (step.type) {
    case "run_agent":
      return `Run agent (${step.key})`;
    case "insert_row":
      return `Insert into ${step.entity}`;
    case "update_row":
      return `Update ${step.entity}`;
    case "upsert_row":
      return `Upsert ${step.entity}`;
    case "webhook":
      return `Webhook ${step.method}`;
    default: {
      const unreachable: never = step;
      return unreachable;
    }
  }
}

export function formatRunStatusLabel(status: AutomationRunStatus): string {
  return status.charAt(0).toUpperCase() + status.slice(1);
}
