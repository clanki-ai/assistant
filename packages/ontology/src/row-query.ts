import { AppError } from "@clanki/contracts/errors";
import { validateRowValue, type RowRecord, type TableColumnInfo } from "./row-validation.ts";
import { classifySqliteStorageKind } from "./sqlite-type.ts";
import type { ListRowsOptions, ListRowsQuery, RowValues } from "@clanki/contracts/ontology/types";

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

  const kind = classifySqliteStorageKind(column.sqlType);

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

  const normalizedFilters: RowRecord = {};
  for (const [columnName, value] of Object.entries(options.filters ?? {})) {
    const column = columnByName.get(columnName);
    if (!column) {
      throw new AppError(`Unknown column "${columnName}"`, "unknown_column", 400);
    }
    normalizedFilters[columnName] = validateRowValue(column, value);
  }

  const sortColumn = options.sort ?? "id";
  if (!columnByName.has(sortColumn)) {
    throw new AppError(`Unknown sort column "${sortColumn}"`, "unknown_column", 400);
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
      throw new AppError(`Unknown column "${key}"`, "unknown_column", 400);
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
