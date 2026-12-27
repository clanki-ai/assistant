import * as Effect from "effect/Effect";

import type { ColumnShape, ListRowsOptions } from "@clanki/contracts/ontology/types";

import {
  InvalidRowInput,
  requireColumn,
  validateRowValue,
  type RowRecord,
} from "./row-validation.ts";

export type NormalizedListRowsOptions = {
  sortColumn: string;
  order: "ASC" | "DESC";
  limit: number;
  offset: number;
  filters: RowRecord;
  columns?: string[];
  beforeId?: number;
};

export const validateListRowsOptions = Effect.fnUntraced(function* (
  columns: ColumnShape[],
  options: ListRowsOptions,
) {
  const columnByName = new Map(columns.map((column) => [column.name, column]));
  const filters: RowRecord = {};
  for (const [name, value] of Object.entries(options.filters ?? {})) {
    filters[name] = yield* validateRowValue(yield* requireColumn(columnByName, name), value);
  }

  const sortColumn = options.sort ?? "id";
  if (!columnByName.has(sortColumn)) {
    return yield* Effect.fail(
      new InvalidRowInput(`Unknown sort column "${sortColumn}"`, "unknown_column"),
    );
  }

  const normalized: NormalizedListRowsOptions = {
    sortColumn,
    order: options.order === "desc" ? "DESC" : "ASC",
    limit: options.limit ?? 100,
    offset: options.offset ?? 0,
    filters,
  };
  if (options.beforeId !== undefined) {
    normalized.beforeId = options.beforeId;
  }
  if (options.columns !== undefined) {
    const names = new Set(["id"]);
    for (const name of options.columns) {
      names.add((yield* requireColumn(columnByName, name)).name);
    }
    normalized.columns = [...names];
  }
  return normalized;
});
