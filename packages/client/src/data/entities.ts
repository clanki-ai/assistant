import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";
import {
  type ColumnType,
  type ColumnShape,
  rowRecordSchema,
  type RowValues,
} from "@clanki/contracts/ontology/types";

import { defineQuery, preload, reload } from "../cache.ts";
import { request } from "../request.ts";
import { loadNewest, loadOlder } from "./pages.ts";

export const entitiesQuery = defineQuery(() => ({
  load: request(entitiesApi, "GET"),
  saved: { name: "entities", schema: entitiesApi.endpoints.GET.data },
}));

export const reloadEntities = reload(entitiesQuery());

/** The entity can be newer than the list. */
export const preloadEntity = Effect.fnUntraced(function* (name: string) {
  const entities = yield* preload(entitiesQuery());
  if (!entities.some((entity) => entity.name === name)) {
    yield* reloadEntities;
  }
});

export const linksQuery = defineQuery(() => ({
  load: request(linksApi, "GET"),
  saved: { name: "links", schema: linksApi.endpoints.GET.data },
}));

export const rowsQuery = defineQuery((entity: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { order: "desc", limit: "100" },
  }),
}));

const rowListSchema = Schema.Struct({
  rows: Schema.Array(rowRecordSchema),
  hasMore: Schema.Boolean,
});

/** Only some columns, because a row can hold a mail. */
type RowListName = { entity: string; columns: string };

const rowPage =
  ({ entity, columns }: RowListName) =>
  (page: { limit: string; beforeId: string | undefined }) =>
    request(rowsApi, "GET", { params: { entity }, query: { columns, order: "desc", ...page } });

export const rowListQuery = defineQuery((entity: string, columns: string) => ({
  load: (current: typeof rowListSchema.Type | undefined) =>
    loadNewest(rowPage({ entity, columns }), current),
  saved: { name: "row-list", schema: rowListSchema },
}));

export const loadOlderRows = (name: RowListName) =>
  loadOlder(rowListQuery(name.entity, name.columns), rowPage(name));

export const reloadRowList = ({ entity, columns }: RowListName) =>
  Effect.all([reloadEntities, reload(rowListQuery(entity, columns))], { concurrency: "unbounded" });

export const rowQuery = defineQuery((entity: string, rowId: string) => ({
  // The server refuses to look for anything but a number.
  load: /^\d+$/.test(rowId)
    ? request(rowsApi, "GET", { params: { entity }, query: { id: rowId } }).pipe(
        Effect.map((rows) => rows.at(0) ?? null),
      )
    : Effect.succeed(null),
  saved: { name: "row", schema: Schema.NullOr(rowRecordSchema) },
}));

export const reloadRow = ({ entity, rowId }: { entity: string; rowId: string }) =>
  Effect.all([reload(rowQuery(entity, rowId)), reload(linksQuery())], {
    concurrency: "unbounded",
  });

export const isLongColumn = (name: string) => name === "body_text" || name === "body_html";

export const findTitleColumn = (columns: readonly ColumnShape[]) =>
  columns.find(({ name, type }) => type === "text" && !isLongColumn(name))?.name;

export function formatValue(value: RowValues[string] | undefined, type?: ColumnType): string {
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (type === "boolean") {
    // The server gives 1 or 0.
    return value === 0 ? "No" : "Yes";
  }
  return String(value);
}

export function getRowTitle(row: typeof rowRecordSchema.Type, column: string | undefined): string {
  const title = column === undefined ? "" : String(row[column] ?? "").trim();
  return title === "" ? `#${row.id}` : title;
}
