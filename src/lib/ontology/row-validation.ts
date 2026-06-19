import { OntologyError } from "./errors.ts";

export type TableColumnInfo = {
  name: string;
  sqlType: string;
  notNull: boolean;
  defaultValue: string | null;
  primaryKey: boolean;
};

export type RowRecord = Record<string, string | number | null>;

export function normalizeSqliteType(sqlType: string): "text" | "integer" | "real" {
  const upper = sqlType.toUpperCase();
  if (upper.includes("INT")) {
    return "integer";
  }
  if (upper.includes("REAL") || upper.includes("FLOA") || upper.includes("DOUB")) {
    return "real";
  }
  return "text";
}

export function validateRowValue(column: TableColumnInfo, value: unknown): string | number | null {
  if (value === null || value === undefined) {
    if (column.notNull && !column.primaryKey && column.defaultValue === null) {
      throw new OntologyError(`Column "${column.name}" is required`, "missing_column", 400);
    }
    return null;
  }

  const kind = normalizeSqliteType(column.sqlType);

  switch (kind) {
    case "text":
      if (typeof value !== "string") {
        throw new OntologyError(`Column "${column.name}" must be a string`, "invalid_value", 400);
      }
      return value;
    case "integer":
      if (typeof value === "boolean") {
        return value ? 1 : 0;
      }
      if (typeof value === "number" && Number.isInteger(value)) {
        return value;
      }
      throw new OntologyError(`Column "${column.name}" must be an integer`, "invalid_value", 400);
    case "real":
      if (typeof value === "number" && !Number.isNaN(value)) {
        return value;
      }
      throw new OntologyError(`Column "${column.name}" must be a number`, "invalid_value", 400);
    default: {
      const exhaustive: never = kind;
      throw new OntologyError(
        `Unsupported column type "${String(exhaustive)}"`,
        "invalid_value",
        400,
      );
    }
  }
}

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

export function validateAndNormalizeRowValues(
  columns: TableColumnInfo[],
  values: Record<string, unknown>,
): RowRecord {
  if (Object.hasOwn(values, "id")) {
    throw new OntologyError(
      'Column "id" is auto-generated and cannot be set',
      "invalid_column",
      400,
    );
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const insertableColumns = columns.filter((column) => !column.primaryKey);

  for (const key of Object.keys(values)) {
    if (!columnByName.has(key)) {
      throw new OntologyError(`Unknown column "${key}"`, "unknown_column", 400);
    }
  }

  const normalized: RowRecord = {};

  for (const column of insertableColumns) {
    if (Object.hasOwn(values, column.name)) {
      normalized[column.name] = validateRowValue(column, values[column.name]);
    } else if (column.notNull && column.defaultValue === null) {
      throw new OntologyError(`Column "${column.name}" is required`, "missing_column", 400);
    }
  }

  return normalized;
}

export function validatePartialRowValues(
  columns: TableColumnInfo[],
  values: Record<string, unknown>,
): RowRecord {
  if (Object.hasOwn(values, "id")) {
    throw new OntologyError(
      'Column "id" is auto-generated and cannot be updated',
      "invalid_column",
      400,
    );
  }

  const keys = Object.keys(values);
  if (keys.length === 0) {
    throw new OntologyError("At least one column value is required", "missing_column", 400);
  }

  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const normalized: RowRecord = {};

  for (const key of keys) {
    const column = columnByName.get(key);
    if (!column) {
      throw new OntologyError(`Unknown column "${key}"`, "unknown_column", 400);
    }
    if (column.primaryKey) {
      throw new OntologyError(`Column "${key}" cannot be updated`, "invalid_column", 400);
    }
    normalized[key] = validateRowValue(column, values[key]);
  }

  return normalized;
}
