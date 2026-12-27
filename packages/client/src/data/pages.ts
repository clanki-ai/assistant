import * as Effect from "effect/Effect";

import { Cache, type ClientServices, type Query } from "../cache.ts";
import type { ClientError } from "../errors.ts";

const ROWS_PER_PAGE = 50;
/** The most that the server gives at once. */
const MAX_ROWS = 1000;

/** The newest rows of a list that can be too long to load at once. */
export type PagedList<Row> = { readonly rows: readonly Row[]; readonly hasMore: boolean };

type LoadPage<Row> = (page: {
  limit: string;
  beforeId: string | undefined;
}) => Effect.Effect<readonly Row[], ClientError, ClientServices>;

const loadRows = Effect.fnUntraced(function* <Row extends { readonly id: number }>(
  loadPage: LoadPage<Row>,
  count: number,
  before?: number,
) {
  const rows: Row[] = [];
  let hasMore = true;
  while (hasMore && rows.length < count) {
    const limit = Math.min(count - rows.length, MAX_ROWS);
    const last = rows.at(-1)?.id ?? before;
    const page = yield* loadPage({
      limit: String(limit),
      beforeId: last === undefined ? undefined : String(last),
    });
    rows.push(...page);
    hasMore = page.length === limit;
  }
  return { rows, hasMore };
});

/** The first page, or as much as the list has already. */
export function loadNewest<Row extends { readonly id: number }>(
  loadPage: LoadPage<Row>,
  current: PagedList<Row> | undefined,
): Effect.Effect<PagedList<Row>, ClientError, ClientServices> {
  const loaded = current?.rows.length ?? 0;
  // A list with all rows makes room for new ones, or they push the oldest out.
  return loadRows(loadPage, current?.hasMore ? loaded : loaded + ROWS_PER_PAGE);
}

export const loadOlder = Effect.fnUntraced(function* <Row extends { readonly id: number }>(
  query: Query<PagedList<Row>>,
  loadPage: LoadPage<Row>,
) {
  const list = query.find(yield* Cache);
  const getLast = () => list.getState().data?.rows.at(-1)?.id;
  let before = getLast();
  while (before !== undefined) {
    const older = yield* loadRows(loadPage, ROWS_PER_PAGE, before);
    const last = getLast();
    if (last === before) {
      list.update(({ rows }) => ({ rows: [...rows, ...older.rows], hasMore: older.hasMore }));
      return;
    }
    // The list was loaded again in the meantime, and ends elsewhere now.
    before = last;
  }
});
