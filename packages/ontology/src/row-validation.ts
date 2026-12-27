import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";
import type { EntityColumn, RowValues } from "@clanki/contracts/ontology/types";

/** The values, or the columns to filter and sort by, do not fit the entity. The code says why. */
export class InvalidRowInput extends AppError {
  readonly _tag = "InvalidRowInput";

  constructor(message: string, code: string, status = 400, options?: ErrorOptions) {
    super(message, code, status, options);
  }
}

export type RowRecord = Record<string, string | number | null>;

/** A row as read from the table of an entity, which always has an id. */
export type SavedRow = RowRecord & { id: number };

export const requireColumn = Effect.fnUntraced(function* (
  columnByName: Map<string, EntityColumn>,
  name: string,
) {
  return (
    columnByName.get(name) ??
    (yield* Effect.fail(new InvalidRowInput(`Unknown column "${name}"`, "unknown_column")))
  );
});

export const validateRowValue = Effect.fnUntraced(function* (
  column: EntityColumn,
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
  }
});

export const validateAndNormalizeRowValues = Effect.fnUntraced(function* (
  columns: EntityColumn[],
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
  columns: EntityColumn[],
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
