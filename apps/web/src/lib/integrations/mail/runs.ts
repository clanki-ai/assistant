import { and, eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationSyncRuns } from "#/db/schema.ts";
import { AppError } from "@clanki/contracts/errors";

import { emptyStats } from "../sync-runs.ts";

/**
 * Records one sync in the history of the integration. Most checks find nothing, so it is only
 * written once `getId` is called.
 */
export function createSyncRun(integrationId: number, cursorBefore: string | null) {
  const startedAt = new Date();
  const stats = emptyStats();
  let id: number | undefined;

  return {
    stats,

    async getId(): Promise<number> {
      if (id === undefined) {
        const db = getDb();
        const { integrationId: owner, status } = integrationSyncRuns;
        const [, rows] = await db.batch([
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
        ]);
        id = rows.at(0)?.id;
      }
      if (id === undefined) {
        throw new AppError("Sync run could not be started", "internal_error", 500);
      }
      return id;
    },

    /** Does nothing when the run was never written. */
    async finish(status: "success" | "partial" | "failed", cursorAfter: string | null) {
      if (id !== undefined) {
        await getDb()
          .update(integrationSyncRuns)
          .set({ status, finishedAt: new Date(), stats: JSON.stringify(stats), cursorAfter })
          .where(eq(integrationSyncRuns.id, id));
      }
    },
  };
}

export type SyncRun = ReturnType<typeof createSyncRun>;
