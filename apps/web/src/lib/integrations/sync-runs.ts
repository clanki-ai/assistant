import { and, eq, lt } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationSyncRuns } from "#/db/schema.ts";

import { stringifyJson } from "./serialize.ts";
import type { SyncStats } from "./types.ts";

export const STALE_SYNC_RUN_MS = 10 * 60 * 1000;

const recoveredStats = (): SyncStats => ({
  fetched: 0,
  inserted: 0,
  updated: 0,
  deleted: 0,
  skipped: 0,
  errors: 0,
});

export async function recoverStaleSyncRuns(integrationId: number): Promise<number[]> {
  const db = getDb();
  const cutoff = new Date(Date.now() - STALE_SYNC_RUN_MS);
  const recovered = await db
    .update(integrationSyncRuns)
    .set({
      status: "failed",
      finishedAt: new Date(),
      stats: stringifyJson(recoveredStats()),
    })
    .where(
      and(
        eq(integrationSyncRuns.integrationId, integrationId),
        eq(integrationSyncRuns.status, "running"),
        lt(integrationSyncRuns.startedAt, cutoff),
      ),
    )
    .returning({ id: integrationSyncRuns.id });

  const runIds = recovered.map((row) => row.id);
  if (runIds.length > 0) {
    console.warn(`Recovered stale sync run(s) for integration ${integrationId}`, { runIds });
  }

  return runIds;
}

/** Syncs run inside this process, so any still marked as running at startup died with the last one. */
export async function failInterruptedSyncRuns(): Promise<void> {
  const db = getDb();
  await db
    .update(integrationSyncRuns)
    .set({ status: "failed", finishedAt: new Date() })
    .where(eq(integrationSyncRuns.status, "running"));
}

export async function hasRunningSyncRun(integrationId: number): Promise<boolean> {
  const db = getDb();
  const [run] = await db
    .select({ id: integrationSyncRuns.id })
    .from(integrationSyncRuns)
    .where(
      and(
        eq(integrationSyncRuns.integrationId, integrationId),
        eq(integrationSyncRuns.status, "running"),
      ),
    )
    .limit(1);

  return Boolean(run);
}
