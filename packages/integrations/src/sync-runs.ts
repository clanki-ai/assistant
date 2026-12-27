import { eq } from "drizzle-orm";

import { integrationSyncRuns } from "@clanki/db/schema";
import { query } from "@clanki/db/service";

/** Syncs run inside this process, so any still marked as running at startup died with the last one. */
export const failInterruptedSyncRuns = query((db) =>
  db
    .update(integrationSyncRuns)
    .set({ status: "failed", finishedAt: new Date() })
    .where(eq(integrationSyncRuns.status, "running")),
);
