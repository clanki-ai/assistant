import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";
import {
  type ColumnType,
  type EntityColumn,
  rowRecordSchema,
  type RowValues,
} from "@clanki/contracts/ontology/types";

import { Cache, defineQuery, preload, reload } from "../cache.ts";
import { request } from "../request.ts";

export const entitiesQuery = defineQuery(() => ({
  load: request(entitiesApi, "GET"),
  saved: { name: "entities", schema: entitiesApi.endpoints.GET.data },
}));

export const reloadEntities = reload(entitiesQuery());

/** The entities for the page of one. It can be newer than the list. */
export const preloadEntity = Effect.fnUntraced(function* (name: string) {
  const entities = yield* preload(entitiesQuery());
  if (!entities.some((entity) => entity.name === name)) {
    yield* reloadEntities;
  }
});

/** The links between all entities. */
export const linksQuery = defineQuery(() => ({
  load: request(linksApi, "GET"),
  saved: { name: "links", schema: linksApi.endpoints.GET.data },
}));

/** The newest rows, the newest first. */
export const rowsQuery = defineQuery((entity: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { order: "desc", limit: "100" },
  }),
}));

const ROWS_PER_PAGE = 50;
/** The most that the server gives at once. */
const MAX_ROWS = 1000;

const rowListSchema = Schema.Struct({
  rows: Schema.Array(rowRecordSchema),
  /** Whether there are older ones. */
  hasMore: Schema.Boolean,
});
type RowList = typeof rowListSchema.Type;

/** `columns` has commas between the names, because a list shows only some: a row can hold a mail. */
type RowListName = { entity: string; columns: string };

/** Rows older than the row `before`, or the newest ones. The newest first. */
const loadRowList = Effect.fnUntraced(function* (
  { entity, columns }: RowListName,
  count: number,
  before?: number,
) {
  const rows: Array<typeof rowRecordSchema.Type> = [];
  let hasMore = true;
  while (hasMore && rows.length < count) {
    const limit = Math.min(count - rows.length, MAX_ROWS);
    const last = rows.at(-1)?.id ?? before;
    const page = yield* request(rowsApi, "GET", {
      params: { entity },
      query: {
        columns,
        order: "desc",
        limit: String(limit),
        beforeId: last === undefined ? undefined : String(last),
      },
    });
    rows.push(...page);
    hasMore = page.length === limit;
  }
  return { rows, hasMore };
});

/** The newest rows, and the older ones that `loadOlderRows()` added. */
export const rowListQuery = defineQuery((entity: string, columns: string) => ({
  load: (current: RowList | undefined) => {
    const loaded = current?.rows.length ?? 0;
    // A list with all rows makes room for new ones, or they push the oldest out.
    return loadRowList({ entity, columns }, current?.hasMore ? loaded : loaded + ROWS_PER_PAGE);
  },
  saved: { name: "row-list", schema: rowListSchema },
}));

/** Adds the next page to the list. */
export const loadOlderRows = Effect.fnUntraced(function* (name: RowListName) {
  const list = rowListQuery(name.entity, name.columns).find(yield* Cache);
  const getLast = () => list.getState().data?.rows.at(-1)?.id;
  let before = getLast();
  while (before !== undefined) {
    const older = yield* loadRowList(name, ROWS_PER_PAGE, before);
    const last = getLast();
    if (last === before) {
      list.update(({ rows }) => ({ rows: [...rows, ...older.rows], hasMore: older.hasMore }));
      return;
    }
    // The list was loaded again in the meantime, and ends elsewhere now.
    before = last;
  }
});

/** Also the entity, for its columns. */
export const reloadRowList = ({ entity, columns }: RowListName) =>
  Effect.all([reloadEntities, reload(rowListQuery(entity, columns))], { concurrency: "unbounded" });

/** All values of one row. Null when there is no such row. */
export const rowQuery = defineQuery((entity: string, rowId: string) => ({
  // The server refuses to look for anything but a number.
  load: /^\d+$/.test(rowId)
    ? request(rowsApi, "GET", { params: { entity }, query: { id: rowId } }).pipe(
        Effect.map((rows) => rows.at(0) ?? null),
      )
    : Effect.succeed(null),
  saved: { name: "row", schema: Schema.NullOr(rowRecordSchema) },
}));

/** Also the links, which tell what its values lead to. */
export const reloadRow = ({ entity, rowId }: { entity: string; rowId: string }) =>
  Effect.all([reload(rowQuery(entity, rowId)), reload(linksQuery())], {
    concurrency: "unbounded",
  });

/** The whole text of a mail is only for the screen of one row. */
export const isLongColumn = (name: string) => name === "body_text" || name === "body_html";

export const findTitleColumn = (columns: readonly EntityColumn[]) =>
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
