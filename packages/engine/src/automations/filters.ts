import type { OntologyEvent } from "@clanki/contracts/ontology/types";

import type { FilterClause, FilterDSL } from "@clanki/contracts/automations/types";

/** A number can stand for a boolean, because SQL and older automations write 1 and 0. */
export const isSameValue = (value: unknown, expected: FilterClause["value"]) =>
  (typeof value === "boolean" && typeof expected === "number" ? Number(value) : value) === expected;

function evaluateClause(row: Record<string, unknown>, clause: FilterClause): boolean {
  // An unknown column, which `neq` and `is_null` would match.
  if (!Object.hasOwn(row, clause.field)) {
    return false;
  }
  const value = row[clause.field];

  switch (clause.op) {
    case "eq":
      return isSameValue(value, clause.value);
    case "neq":
      return !isSameValue(value, clause.value);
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
  }
}

export function matchesFilter(filter: FilterDSL | undefined, event: OntologyEvent): boolean {
  return filter?.all?.every((clause) => evaluateClause(event.row, clause)) ?? true;
}
