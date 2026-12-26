import type { OntologyEvent } from "@clanki/contracts/ontology/types";

import type { FilterClause, FilterDSL } from "@clanki/contracts/automations/types";

function getFieldValue(row: Record<string, unknown>, field: string): unknown {
  return row[field];
}

function evaluateClause(row: Record<string, unknown>, clause: FilterClause): boolean {
  const value = getFieldValue(row, clause.field);

  switch (clause.op) {
    case "eq":
      return value === clause.value;
    case "neq":
      return value !== clause.value;
    case "contains":
      return typeof value === "string" && typeof clause.value === "string"
        ? value.includes(clause.value)
        : false;
    case "starts_with":
      return typeof value === "string" && typeof clause.value === "string"
        ? value.startsWith(clause.value)
        : false;
    case "ends_with":
      return typeof value === "string" && typeof clause.value === "string"
        ? value.endsWith(clause.value)
        : false;
    case "gt":
      return typeof value === "number" && typeof clause.value === "number"
        ? value > clause.value
        : false;
    case "gte":
      return typeof value === "number" && typeof clause.value === "number"
        ? value >= clause.value
        : false;
    case "lt":
      return typeof value === "number" && typeof clause.value === "number"
        ? value < clause.value
        : false;
    case "lte":
      return typeof value === "number" && typeof clause.value === "number"
        ? value <= clause.value
        : false;
    case "is_null":
      return value === null || value === undefined;
    case "is_not_null":
      return value !== null && value !== undefined;
    default:
      return false;
  }
}

export function matchesFilter(filter: FilterDSL | undefined, event: OntologyEvent): boolean {
  if (!filter?.all || filter.all.length === 0) {
    return true;
  }

  return filter.all.every((clause) => evaluateClause(event.row, clause));
}
