import * as Effect from "effect/Effect";

import { getTimeZone, isDay, parseMoment } from "@clanki/contracts/dates";
import { AppError } from "@clanki/contracts/errors";
import type { ColumnShape, RowValues } from "@clanki/contracts/ontology/types";

export class InvalidRowInput extends AppError {
  readonly _tag = "InvalidRowInput";

  constructor(message: string, code: string, status = 400, options?: ErrorOptions) {
    super(message, code, status, options);
  }
}

export type RowRecord = Record<string, string | number | null>;

export type SavedRow = RowRecord & { id: number };

export const requireColumn = Effect.fnUntraced(function* (
  columnByName: Map<string, ColumnShape>,
  name: string,
) {
  return (
    columnByName.get(name) ??
    (yield* Effect.fail(new InvalidRowInput(`Unknown column "${name}"`, "unknown_column")))
  );
});

/** Outside of these years, ISO text needs more than four digits. */
const FIRST_MOMENT = Date.parse("0001-01-01T00:00Z");
const LAST_MOMENT = Date.parse("9999-12-31T00:00Z");

const readMoment = Effect.fnUntraced(function* (name: string, value: string | number | boolean) {
  if (typeof value === "string" && isDay(value)) {
    return yield* Effect.fail(
      new InvalidRowInput(
        `Column "${name}" must have a time too, such as ${value}T14:05. For only a day, use a column of the type date`,
        "invalid_value",
      ),
    );
  }
  const time = typeof value === "string" ? parseMoment(value) : value;
  return typeof time === "number" &&
    Number.isInteger(time) &&
    time >= FIRST_MOMENT &&
    time <= LAST_MOMENT
    ? time
    : yield* Effect.fail(
        new InvalidRowInput(
          `Column "${name}" must be a time that exists, such as 2026-12-30T14:05 in the time zone ${getTimeZone()}, 2026-12-30T14:05:00+01:00 with an offset, or milliseconds since 1970 (UTC)`,
          "invalid_value",
        ),
      );
});

export const validateRowValue = Effect.fnUntraced(function* (
  column: ColumnShape,
  value: RowValues[string],
) {
  if (value === null) {
    if (column.required && column.name !== "id") {
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" is required`, "missing_column"),
      );
    }
    return null;
  }

  switch (column.type) {
    case "text":
      if (typeof value !== "string") {
        return yield* Effect.fail(
          new InvalidRowInput(`Column "${column.name}" must be a string`, "invalid_value"),
        );
      }
      return value;
    case "integer":
    case "boolean":
      if (typeof value === "boolean") {
        return value ? 1 : 0;
      }
      if (typeof value === "number" && Number.isSafeInteger(value)) {
        return value;
      }
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" must be an integer`, "invalid_value"),
      );
    case "real":
      if (typeof value === "number") {
        return value;
      }
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" must be a number`, "invalid_value"),
      );
    case "date":
      if (typeof value === "string" && isDay(value)) {
        return value;
      }
      return yield* Effect.fail(
        new InvalidRowInput(
          `Column "${column.name}" must be a day that exists, such as 2026-12-30, without a time`,
          "invalid_value",
        ),
      );
    case "datetime":
      return yield* readMoment(column.name, value);
  }
});

export const validateAndNormalizeRowValues = Effect.fnUntraced(function* (
  columns: ColumnShape[],
  values: RowValues,
) {
  if (Object.hasOwn(values, "id")) {
    return yield* Effect.fail(
      new InvalidRowInput('Column "id" is auto-generated and cannot be set', "invalid_column"),
    );
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));

  for (const key of Object.keys(values)) {
    yield* requireColumn(columnByName, key);
  }

  const normalized: RowRecord = {};

  for (const column of columns) {
    const value = Object.hasOwn(values, column.name) ? values[column.name] : null;
    normalized[column.name] = yield* validateRowValue(column, value ?? null);
  }

  return normalized;
});

export const validatePartialRowValues = Effect.fnUntraced(function* (
  columns: ColumnShape[],
  values: RowValues,
) {
  if (Object.hasOwn(values, "id")) {
    return yield* Effect.fail(
      new InvalidRowInput('Column "id" is auto-generated and cannot be updated', "invalid_column"),
    );
  }

  const entries = Object.entries(values);
  if (entries.length === 0) {
    return yield* Effect.fail(
      new InvalidRowInput("At least one column value is required", "missing_column"),
    );
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const normalized: RowRecord = {};

  for (const [name, value] of entries) {
    normalized[name] = yield* validateRowValue(yield* requireColumn(columnByName, name), value);
  }

  return normalized;
});
