import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { integrationSyncRuns } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import {
  integrationSyncRunRecordSchema,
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

class SyncRunNotFound extends AppError {
  readonly _tag = "SyncRunNotFound";

  constructor(id: number) {
    super(`Sync run ${id} not found`, "sync_run_not_found", 404);
  }
}

export const requireSyncRun = Effect.fnUntraced(function* (id: number) {
  const rows = yield* query((db) =>
    db
      .select({ status: integrationSyncRuns.status, stats: integrationSyncRuns.stats })
      .from(integrationSyncRuns)
      .where(eq(integrationSyncRuns.id, id)),
  );
  const row = rows.at(0) ?? (yield* Effect.fail(new SyncRunNotFound(id)));
  return parseUnknown(
    integrationSyncRunRecordSchema,
    { ...row, stats: parseJsonRecord(row.stats) },
    "Unexpected record of a sync",
  );
});

/** Syncs run inside this process, so any still marked as running at startup died with the last one. */
export const failInterruptedSyncRuns = query((db) =>
  db
    .update(integrationSyncRuns)
    .set({ status: "failed", finishedAt: new Date() })
    .where(eq(integrationSyncRuns.status, "running")),
);
