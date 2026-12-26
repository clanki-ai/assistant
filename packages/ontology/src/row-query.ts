import * as Effect from "effect/Effect";

import type { ListRowsOptions, ListRowsQuery, RowValues } from "@clanki/contracts/ontology/types";

import {
  InvalidRowInput,
  requireColumn,
  validateRowValue,
  type RowRecord,
  type TableColumnInfo,
} from "./row-validation.ts";
import { classifySqliteStorageKind } from "./sqlite-type.ts";

export type NormalizedListRowsOptions = {
  sortColumn: string;
  order: "ASC" | "DESC";
  limit: number;
  filters: RowRecord;
  /** All of them by default. */
  columns?: string[];
  beforeId?: number;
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

export const validateListRowsOptions = Effect.fnUntraced(function* (
  columns: TableColumnInfo[],
  options: ListRowsOptions,
) {
  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const filteredColumns: Array<{ column: TableColumnInfo; value: unknown }> = [];
  for (const [name, value] of Object.entries(options.filters ?? {})) {
    filteredColumns.push({ column: yield* requireColumn(columnByName, name), value });
  }

  const sortColumn = options.sort ?? "id";
  if (!columnByName.has(sortColumn)) {
    return yield* Effect.fail(
      new InvalidRowInput(`Unknown sort column "${sortColumn}"`, "unknown_column"),
    );
  }

  const filters: RowRecord = {};
  for (const { column, value } of filteredColumns) {
    filters[column.name] = yield* validateRowValue(column, value);
  }

  const normalized: NormalizedListRowsOptions = {
    sortColumn,
    order: options.order === "desc" ? "DESC" : "ASC",
    limit: options.limit ?? 100,
    filters,
  };
  return normalized;
});

const RESERVED = new Set(["sort", "order", "limit", "columns", "beforeId"]);

export const parseListRowsQueryParams = Effect.fnUntraced(function* (
  columns: TableColumnInfo[],
  searchParams: URLSearchParams,
  query: ListRowsQuery,
) {
  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const filters: RowValues = {};

  for (const [key, value] of searchParams.entries()) {
    if (!RESERVED.has(key)) {
      filters[key] = parseQueryFilterValue(yield* requireColumn(columnByName, key), value);
    }
  }

  const { columns: columnList, beforeId, ...options } = query;
  const normalized = yield* validateListRowsOptions(columns, { ...options, filters });
  if (beforeId !== undefined) {
    normalized.beforeId = beforeId;
  }
  if (columnList !== undefined) {
    const names = new Set(["id"]);
    for (const name of columnList.split(",")) {
      names.add((yield* requireColumn(columnByName, name)).name);
    }
    normalized.columns = [...names];
  }
  return normalized;
});
