import { eq } from "drizzle-orm";

import { getDb } from "@clanki/db";
import { integrationSyncRuns } from "@clanki/db/schema";
import { AppError } from "@clanki/contracts/errors";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import {
  integrationSyncRunRecordSchema,
  type IntegrationSyncRunRecord,
  type SyncStats,
} from "@clanki/contracts/integrations/types";

export const emptyStats = (): SyncStats => ({
  fetched: 0,
  inserted: 0,
  updated: 0,
  deleted: 0,
  skipped: 0,
  errors: 0,
});

export async function requireSyncRun(id: number): Promise<IntegrationSyncRunRecord> {
  const rows = await getDb()
    .select({ status: integrationSyncRuns.status, stats: integrationSyncRuns.stats })
    .from(integrationSyncRuns)
    .where(eq(integrationSyncRuns.id, id));
  const row = rows.at(0);
  if (!row) {
    throw new AppError(`Sync run ${id} not found`, "sync_run_not_found", 404);
  }
  return parseUnknown(
    integrationSyncRunRecordSchema,
    { ...row, stats: parseJsonRecord(row.stats) },
    "Unexpected record of a sync",
  );
}

/** Syncs run inside this process, so any still marked as running at startup died with the last one. */
export async function failInterruptedSyncRuns(): Promise<void> {
  const db = getDb();
  await db
    .update(integrationSyncRuns)
    .set({ status: "failed", finishedAt: new Date() })
    .where(eq(integrationSyncRuns.status, "running"));
}
