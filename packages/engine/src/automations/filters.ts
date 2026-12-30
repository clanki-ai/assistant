import type { FilterClause, FilterDSL } from "@clanki/contracts/automations/types";
import { getDayBounds, isDay, parseMoment, parseRelativeDay } from "@clanki/contracts/dates";
import type { ColumnShape, ColumnType } from "@clanki/contracts/ontology/types";

import { extractTemplatePaths } from "./templates.ts";
import { resolveRelativeDay, type Today } from "./today.ts";

type Columns = ReadonlyArray<Pick<ColumnShape, "name" | "type">>;

/** A number can stand for a boolean, because SQL and older automations write 1 and 0. */
export const isSameValue = (value: unknown, expected: FilterClause["value"]) =>
  (typeof value === "boolean" && typeof expected === "number" ? Number(value) : value) === expected;

/** By where the value lies: before (-1), in (0) or after (1) what it is compared with. */
const DATE_TESTS: Partial<Record<FilterClause["op"], (position: number) => boolean>> = {
  eq: (position) => position === 0,
  neq: (position) => position !== 0,
  gt: (position) => position > 0,
  gte: (position) => position >= 0,
  lt: (position) => position < 0,
  lte: (position) => position <= 0,
};

const isDateType = (type: ColumnType | undefined) => type === "date" || type === "datetime";

const findType = (columns: Columns, field: string) =>
  columns.find(({ name }) => name === field)?.type;

type Bounds = { start: string | number; end: string | number };

/** Null when a column of that type cannot be compared with it. */
function readBounds(type: ColumnType, value: unknown, today: Today): Bounds | null {
  const day =
    resolveRelativeDay(value, today) ?? (typeof value === "string" && isDay(value) ? value : null);
  if (day !== null) {
    return type === "date" ? { start: day, end: day } : getDayBounds(day, today.timeZone);
  }
  if (type === "date") {
    return null;
  }
  const time = typeof value === "string" ? parseMoment(value, today.timeZone) : value;
  return typeof time === "number" ? { start: time, end: time } : null;
}

function evaluateDate(
  type: ColumnType,
  value: unknown,
  expected: FilterClause["value"],
  test: (position: number) => boolean,
  today: Today,
): boolean {
  const bounds = readBounds(type, expected, today);
  if (bounds === null || typeof value !== "string") {
    return false;
  }
  const at = type === "date" ? value : parseMoment(value);
  return at !== null && test(at < bounds.start ? -1 : at > bounds.end ? 1 : 0);
}

const isRelativeDay = (value: unknown) =>
  typeof value === "string" && parseRelativeDay(value) !== null;

const isEmpty = (value: unknown) => value === null || value === undefined;

function evaluateClause(
  row: Record<string, unknown>,
  clause: FilterClause,
  columns: Columns,
  today: Today,
): boolean {
  // An unknown column, which `neq` and `is_null` would match.
  if (!Object.hasOwn(row, clause.field)) {
    return false;
  }
  const value = row[clause.field];
  const type = findType(columns, clause.field);
  const test = DATE_TESTS[clause.op];
  if (type && isDateType(type) && test && !isEmpty(clause.value)) {
    return value === null
      ? clause.op === "neq"
      : evaluateDate(type, value, clause.value, test, today);
  }
  // The column was made after the automation, and is no date. `neq` would match every row.
  if (isRelativeDay(clause.value)) {
    return false;
  }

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
      return isEmpty(value);
    case "is_not_null":
      return !isEmpty(value);
  }
}

export function matchesFilter(
  filter: FilterDSL | undefined,
  row: Record<string, unknown>,
  columns: Columns,
  today: Today,
): boolean {
  return filter?.all?.every((clause) => evaluateClause(row, clause, columns, today)) ?? true;
}

/** What is wrong with a value that has a template. Null when nothing is. */
export const findTemplateProblem = (value: unknown) =>
  typeof value === "string" && extractTemplatePaths(value).length > 0 && !isRelativeDay(value)
    ? `cannot be compared with "${value}". The only template here is {{today}}, with whole days added or taken off, such as {{today+1}} or {{today-7}}`
    : null;

function findClauseProblem(
  { field, op, value }: FilterClause,
  columns: Columns,
  today: Today,
): string | null {
  const type = findType(columns, field);
  const isRelative = isRelativeDay(value);
  if (op === "is_null" || op === "is_not_null") {
    return null;
  }
  if (!DATE_TESTS[op]) {
    return isRelative
      ? `cannot use ${op} with ${value}. Use eq, neq, gt, gte, lt or lte`
      : findTemplateProblem(value);
  }
  if (!type || !isDateType(type)) {
    return type && isRelative
      ? `has the type ${type}, and ${value} only works on a column of the type date or datetime`
      : findTemplateProblem(value);
  }
  if ((op === "eq" || op === "neq") && value === null) {
    return null;
  }
  return (
    findTemplateProblem(value) ??
    (readBounds(type, value, today)
      ? null
      : `has the type ${type}, so compare it with a day such as 2026-12-30 or {{today}}${
          type === "date"
            ? ""
            : ", with a time such as 2026-12-30T14:05:00+01:00, or with milliseconds since 1970 (UTC)"
        }`)
  );
}

/** Refuses what can never match. Without columns, the entity may still have to be made. */
export function findFilterProblem(
  filter: FilterDSL | undefined,
  columns: Columns,
  today: Today,
): string | null {
  for (const clause of filter?.all ?? []) {
    const problem = findClauseProblem(clause, columns, today);
    if (problem !== null) {
      return `Column "${clause.field}" ${problem}`;
    }
  }
  return null;
}
