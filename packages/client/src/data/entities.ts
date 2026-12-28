import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import {
  type ColumnRecord,
  type ColumnShape,
  type linkRecordSchema,
  rowRecordSchema,
  type RowValues,
} from "@clanki/contracts/ontology/types";

import { defineQuery, preload, reload } from "../cache.ts";
import { getSpace, Platform } from "../platform.ts";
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

/** The server does not tell a guest which columns link to another table. */
const loadLinks = Effect.gen(function* () {
  const { connection } = yield* Platform;
  return getSpace(yield* connection) === null ? yield* request(linksApi, "GET") : [];
});

export const linksQuery = defineQuery(() => ({
  load: loadLinks,
  saved: { name: "links", schema: linksApi.endpoints.GET.data },
}));

export const reloadTables = Effect.all([reloadEntities, reload(linksQuery())], {
  concurrency: "unbounded",
});

type Row = typeof rowRecordSchema.Type;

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
  Effect.all([reloadTables, reload(rowListQuery(entity, columns))], { concurrency: "unbounded" });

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
  Effect.all([reloadTables, reload(rowQuery(entity, rowId))], {
    concurrency: "unbounded",
  });

export const isLongColumn = (name: string) => name === "body_text" || name === "body_html";

export const findTitleColumn = (columns: readonly ColumnShape[]) =>
  columns.find(({ name, type }) => type === "text" && !isLongColumn(name))?.name;

export type ShownColumn = ColumnRecord & {
  label: string;
  /** The table that the column links to. */
  target: string | null;
};

/** All but the ID, which means nothing to users. */
export const getShownColumns = (
  entity: { name: string; columns: readonly ColumnRecord[] },
  links: ReadonlyArray<typeof linkRecordSchema.Type>,
): ShownColumn[] =>
  entity.columns
    .filter(({ name }) => name !== "id")
    .map((column) => {
      const link = links.find(
        ({ source, columnName }) => source === entity.name && columnName === column.name,
      );
      return {
        ...column,
        label: toReadableName(link?.linkName ?? column.name),
        target: link?.target ?? null,
      };
    });

export function formatValue(
  // A row loaded before a column was added does not have it.
  row: Partial<RowValues>,
  { name, type, target }: Pick<ShownColumn, "name" | "type" | "target">,
): string {
  const value = row[name];
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (target !== null) {
    return `${toReadableName(target)} #${value}`;
  }
  if (type === "boolean") {
    // The server gives 1 or 0.
    return value === 0 ? "No" : "Yes";
  }
  return String(value);
}

export function getRowTitle(row: Row, column: string | undefined): string {
  const title = column === undefined ? "" : String(row[column] ?? "").trim();
  return title === "" ? `#${row.id}` : title;
}

/** For the top of its page, where a number alone would not say what it is. */
export function getPageTitle(entity: { name: string; columns: readonly ColumnRecord[] }, row: Row) {
  const title = getRowTitle(row, findTitleColumn(entity.columns));
  return title === `#${row.id}` ? `${toReadableName(entity.name)} ${title}` : title;
}
