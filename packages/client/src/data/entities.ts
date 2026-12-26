import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { entitiesApi, linksApi, rowsApi } from "@clanki/contracts/api/endpoints";
import { rowRecordSchema } from "@clanki/contracts/ontology/types";

import { defineQuery, reload, update } from "../cache.ts";
import { request } from "../request.ts";

export const entitiesQuery = defineQuery(() => ({
  load: request(entitiesApi, "GET"),
  saved: { name: "entities", schema: entitiesApi.endpoints.GET.data },
}));

export const reloadEntities = reload(entitiesQuery());

/** The links between all entities. */
export const linksQuery = defineQuery(() => ({
  load: request(linksApi, "GET"),
  saved: { name: "links", schema: linksApi.endpoints.GET.data },
}));

/** The newest rows, the newest first. */
export const rowsQuery = defineQuery((entity: string) => ({
  load: request(rowsApi, "GET", {
    params: { entity },
    query: { sort: "id", order: "desc", limit: "100" },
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
  load: (current: RowList | undefined) =>
    loadRowList({ entity, columns }, Math.max(current?.rows.length ?? 0, ROWS_PER_PAGE)),
  saved: { name: "row-list", schema: rowListSchema },
}));

/** Adds the next page to the list, which ends with the row `before`. */
export const loadOlderRows = Effect.fnUntraced(function* ({
  before,
  ...name
}: RowListName & { before: number }) {
  const older = yield* loadRowList(name, ROWS_PER_PAGE, before);
  yield* update(rowListQuery(name.entity, name.columns), (list) =>
    // Unless it was loaded again in the meantime, and ends elsewhere now.
    list.rows.at(-1)?.id === before
      ? { rows: [...list.rows, ...older.rows], hasMore: older.hasMore }
      : list,
  );
});

/** Also the entity, for its columns. */
export const reloadRowList = ({ entity, columns }: RowListName) =>
  Effect.all([reloadEntities, reload(rowListQuery(entity, columns))], { concurrency: "unbounded" });

/** All values of one row. Null when there is no such row. */
export const rowQuery = defineQuery((entity: string, rowId: string) => ({
  load: request(rowsApi, "GET", { params: { entity }, query: { id: rowId } }).pipe(
    Effect.map((rows) => rows.at(0) ?? null),
  ),
  saved: { name: "row", schema: Schema.NullOr(rowRecordSchema) },
}));

/** Also the links, which tell what its values lead to. */
export const reloadRow = ({ entity, rowId }: { entity: string; rowId: string }) =>
  Effect.all([reload(rowQuery(entity, rowId)), reload(linksQuery())], {
    concurrency: "unbounded",
  });
