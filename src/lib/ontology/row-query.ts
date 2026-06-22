import { OntologyError } from "./errors.ts";
import { classifySqliteStorageType } from "./introspect.ts";
import { validateRowValue, type RowRecord, type TableColumnInfo } from "./row-validation.ts";
import type { ListRowsOptions, ListRowsQuery, RowValues } from "./types.ts";

export type NormalizedListRowsOptions = {
  sortColumn: string;
  order: "ASC" | "DESC";
  limit: number;
  filters: RowRecord;
};

function parseQueryFilterValue(
  column: TableColumnInfo,
  raw: string,
): string | number | boolean | null {
  if (raw === "null") {
    return null;
  }

  if (raw === "true") {
    return true;
  }

  if (raw === "false") {
    return false;
  }

  const kind = classifySqliteStorageType(column.sqlType);
  if (kind === "integer" && /^-?\d+$/.test(raw)) {
    return Number.parseInt(raw, 10);
  }

  if (kind === "real" && /^-?\d+(\.\d+)?$/.test(raw)) {
    return Number.parseFloat(raw);
  }

  return raw;
}

export function validateListRowsOptions(
  columns: TableColumnInfo[],
  options: ListRowsOptions,
): NormalizedListRowsOptions {
  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const filters = options.filters ?? {};

  for (const key of Object.keys(filters)) {
    if (!columnByName.has(key)) {
      throw new OntologyError(`Unknown column "${key}"`, "unknown_column", 400);
    }
  }

  const sortColumn = options.sort ?? "id";
  if (!columnByName.has(sortColumn)) {
    throw new OntologyError(`Unknown sort column "${sortColumn}"`, "unknown_column", 400);
  }

  const normalizedFilters: RowRecord = {};
  for (const [columnName, value] of Object.entries(filters)) {
    normalizedFilters[columnName] = validateRowValue(columnByName.get(columnName)!, value);
  }

  return {
    sortColumn,
    order: options.order === "desc" ? "DESC" : "ASC",
    limit: options.limit ?? 100,
    filters: normalizedFilters,
  };
}

export function parseListRowsQueryParams(
  columns: TableColumnInfo[],
  searchParams: URLSearchParams,
  query: ListRowsQuery,
) {
  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const reserved = new Set(["sort", "order", "limit"]);
  const filters: RowValues = {};

  for (const [key, value] of searchParams.entries()) {
    if (reserved.has(key)) {
      continue;
    }

    const column = columnByName.get(key);
    if (!column) {
      throw new OntologyError(`Unknown column "${key}"`, "unknown_column", 400);
    }

    filters[key] = parseQueryFilterValue(column, value);
  }

  return validateListRowsOptions(columns, {
    sort: query.sort,
    order: query.order,
    limit: query.limit,
    filters,
  });
}
