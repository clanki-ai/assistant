import * as Effect from "effect/Effect";

import { rowChangesApi } from "@clanki/contracts/api/endpoints";
import { rowChangeEventSchema } from "@clanki/contracts/ontology/types";

import { defineQuery, type QueryState } from "../cache.ts";
import { requestEvents } from "../request.ts";

type RowChanges = {
  /** Another number means that changes may have been missed. Zero until the server tells them. */
  readonly connection: number;
  /** How often the rows of an entity changed. */
  readonly counts: ReadonlyMap<string, number>;
};

const NONE: RowChanges = { connection: 0, counts: new Map() };

/** One connection for all that follow, which ends with the last of them. */
export const rowChangesQuery = defineQuery(() => ({
  load: (current: RowChanges | undefined) => Effect.succeed(current ?? NONE),
  live: {
    isNeeded: () => true,
    follow: (change) =>
      requestEvents(rowChangesApi, {}, rowChangeEventSchema, (event) =>
        change(({ connection, counts }) => {
          if (event.type === "following") {
            return { connection: connection + 1, counts };
          }
          const next = new Map(counts);
          for (const entity of event.entities) {
            next.set(entity, (next.get(entity) ?? 0) + 1);
          }
          return { connection, counts: next };
        }),
      ),
  },
}));

/** Or cannot, for now. */
export const isFollowing = ({ data, error }: QueryState<RowChanges>) =>
  error !== null || (data !== undefined && data.connection > 0);

/** Without `entities`, any change counts. So does losing the connection, which hides changes. */
export function mayHaveChanged(
  before: QueryState<RowChanges>,
  now: QueryState<RowChanges>,
  entities: readonly string[] | undefined,
): boolean {
  return (
    (before.error === null) !== (now.error === null) ||
    before.data?.connection !== now.data?.connection ||
    (entities
      ? entities.some((entity) => before.data?.counts.get(entity) !== now.data?.counts.get(entity))
      : before.data !== now.data)
  );
}
