import { and, eq } from "drizzle-orm";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import type { SyncStats } from "@clanki/contracts/integrations/types";
import { integrationSyncRuns } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

/**
 * Records one sync in the history of the integration. Most checks find nothing, so it is only
 * written once `getId` is called.
 */
export const createSyncRun = Effect.fnUntraced(function* (
  integrationId: number,
  cursorBefore: string | null,
) {
  const startedAt = new Date(yield* Clock.currentTimeMillis);
  const stats: SyncStats = {
    fetched: 0,
    inserted: 0,
    updated: 0,
    deleted: 0,
    skipped: 0,
    errors: 0,
  };
  let id: number | undefined;

  /** Uninterruptible, because `finish` has to know about a run that is written. */
  const getId = Effect.gen(function* () {
    if (id === undefined) {
      const { integrationId: owner, status } = integrationSyncRuns;
      const [, rows] = yield* query((db) =>
        db.batch([
          // One that could not be closed, because only one sync runs at a time.
          db
            .update(integrationSyncRuns)
            .set({ status: "failed", finishedAt: startedAt })
            .where(and(eq(owner, integrationId), eq(status, "running"))),
          db
            .insert(integrationSyncRuns)
            .values({
              integrationId,
              status: "running",
              startedAt,
              stats: JSON.stringify(stats),
              cursorBefore,
            })
            .returning({ id: integrationSyncRuns.id }),
        ]),
      );
      id = rows.at(0)?.id;
    }
    return id ?? (yield* Effect.die(new Error("The sync run was not saved")));
  }).pipe(Effect.uninterruptible);

  /** Does nothing when the run was never written. */
  const finish = Effect.fnUntraced(function* (
    status: "success" | "partial" | "failed",
    cursorAfter: string | null,
  ) {
    if (id === undefined) {
      return;
    }
    const finished = eq(integrationSyncRuns.id, id);
    const finishedAt = new Date(yield* Clock.currentTimeMillis);
    yield* query((db) =>
      db
        .update(integrationSyncRuns)
        .set({ status, finishedAt, stats: JSON.stringify(stats), cursorAfter })
        .where(finished),
    );
  });

  return { stats, getId, finish };
});

export type SyncRun = Effect.Success<ReturnType<typeof createSyncRun>>;
