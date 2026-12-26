import * as Effect from "effect/Effect";

import { AppError } from "@clanki/contracts/errors";

import { classifySqliteStorageKind } from "./sqlite-type.ts";

/** The values, or the columns to filter and sort by, do not fit the entity. The code says why. */
export class InvalidRowInput extends AppError {
  readonly _tag = "InvalidRowInput";

  constructor(message: string, code: string, status = 400, options?: ErrorOptions) {
    super(message, code, status, options);
  }
}

export type TableColumnInfo = {
  name: string;
  sqlType: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
};

export type RowRecord = Record<string, string | number | null>;

/** A row as read from the table of an entity, which always has an id. */
export type SavedRow = RowRecord & { id: number };

export const requireColumn = Effect.fnUntraced(function* (
  columnByName: Map<string, TableColumnInfo>,
  name: string,
) {
  return (
    columnByName.get(name) ??
    (yield* Effect.fail(new InvalidRowInput(`Unknown column "${name}"`, "unknown_column")))
  );
});

export const validateRowValue = Effect.fnUntraced(function* (
  column: TableColumnInfo,
  value: unknown,
) {
  if (value === null || value === undefined) {
    if (column.notNull && !column.primaryKey && column.defaultValue === null) {
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" is required`, "missing_column"),
      );
    }
    return null;
  }

  switch (classifySqliteStorageKind(column.sqlType)) {
    case "text":
      if (typeof value !== "string") {
        return yield* Effect.fail(
          new InvalidRowInput(`Column "${column.name}" must be a string`, "invalid_value"),
        );
      }
      return value;
    case "integer":
      if (typeof value === "boolean") {
        return value ? 1 : 0;
      }
      if (typeof value === "number" && Number.isInteger(value)) {
        return value;
      }
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" must be an integer`, "invalid_value"),
      );
    case "real":
      if (typeof value === "number" && !Number.isNaN(value)) {
        return value;
      }
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" must be a number`, "invalid_value"),
      );
  }
});

/**
 * A foreign key only needs an existence check when the row actually carries a
 * non-null value for its column. Normalized rows omit absent optional columns
 * entirely, so the lookup must treat a missing key the same as an explicit
 * null — otherwise it would query `WHERE id = undefined` and wrongly reject the
 * row with `foreign_key_not_found`.
 */
export function shouldCheckForeignKey(values: RowRecord, columnName: string): boolean {
  if (!Object.hasOwn(values, columnName)) {
    return false;
  }

  return values[columnName] !== null;
}

export const validateAndNormalizeRowValues = Effect.fnUntraced(function* (
  columns: TableColumnInfo[],
  values: Record<string, unknown>,
) {
  if (Object.hasOwn(values, "id")) {
    return yield* Effect.fail(
      new InvalidRowInput('Column "id" is auto-generated and cannot be set', "invalid_column"),
    );
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const insertableColumns = columns.filter((column) => !column.primaryKey);

  for (const key of Object.keys(values)) {
    yield* requireColumn(columnByName, key);
  }

  const normalized: RowRecord = {};

  for (const column of insertableColumns) {
    if (Object.hasOwn(values, column.name)) {
      normalized[column.name] = yield* validateRowValue(column, values[column.name]);
    } else if (column.notNull && column.defaultValue === null) {
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${column.name}" is required`, "missing_column"),
      );
    }
  }

  return normalized;
});

export const validatePartialRowValues = Effect.fnUntraced(function* (
  columns: TableColumnInfo[],
  values: Record<string, unknown>,
) {
  if (Object.hasOwn(values, "id")) {
    return yield* Effect.fail(
      new InvalidRowInput('Column "id" is auto-generated and cannot be updated', "invalid_column"),
    );
  }

  const keys = Object.keys(values);
  if (keys.length === 0) {
    return yield* Effect.fail(
      new InvalidRowInput("At least one column value is required", "missing_column"),
    );
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const normalized: RowRecord = {};

  for (const key of keys) {
    const column = yield* requireColumn(columnByName, key);
    if (column.primaryKey) {
      return yield* Effect.fail(
        new InvalidRowInput(`Column "${key}" cannot be updated`, "invalid_column"),
      );
    }
    normalized[key] = yield* validateRowValue(column, values[key]);
  }

  return normalized;
});
