import { eq } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationSyncRuns } from "#/db/schema.ts";
import { AppError } from "#/lib/errors.ts";

import { isD1TransientError, isSyncAlreadyRunningError } from "./errors.ts";

const D1_RETRY_ATTEMPTS = 3;
const D1_RETRY_BASE_DELAY_MS = 50;

type FinalizeSyncRunInput = {
  status: "success" | "partial" | "failed";
  finishedAt: Date;
  stats: string;
  cursorAfter?: string | null;
};

async function sleep(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function withD1Retry<T>(operation: () => Promise<T>): Promise<T> {
  let lastError: unknown;

  for (let attempt = 0; attempt < D1_RETRY_ATTEMPTS; attempt++) {
    try {
      return await operation();
    } catch (error) {
      lastError = error;

      if (!isD1TransientError(error) || attempt === D1_RETRY_ATTEMPTS - 1) {
        throw error;
      }

      await sleep(D1_RETRY_BASE_DELAY_MS * (attempt + 1));
    }
  }

  throw lastError;
}

function mapSyncRunFinalizeError(error: unknown): unknown {
  if (isSyncAlreadyRunningError(error)) {
    return new AppError("A sync is already running for this integration", "sync_in_progress", 409);
  }

  return error;
}

export async function finalizeSyncRun(
  runId: number,
  update: FinalizeSyncRunInput,
): Promise<typeof integrationSyncRuns.$inferSelect> {
  const db = getDb();
  let lastError: unknown;

  for (let attempt = 0; attempt < D1_RETRY_ATTEMPTS; attempt++) {
    try {
      return await withD1Retry(async () => {
        const completedRuns = await db
          .update(integrationSyncRuns)
          .set(update)
          .where(eq(integrationSyncRuns.id, runId))
          .returning();

        const completed = completedRuns.at(0);
        if (completed) {
          return completed;
        }

        throw new AppError("Sync run could not be completed", "internal_error", 500);
      });
    } catch (error) {
      lastError = error;

      if (isSyncAlreadyRunningError(error) && attempt < D1_RETRY_ATTEMPTS - 1) {
        await sleep(D1_RETRY_BASE_DELAY_MS * (attempt + 1));
        continue;
      }

      throw mapSyncRunFinalizeError(error);
    }
  }

  throw mapSyncRunFinalizeError(lastError);
}

export async function markSyncRunFailed(
  runId: number,
  finishedAt: Date,
  stats: string,
): Promise<void> {
  try {
    await finalizeSyncRun(runId, {
      status: "failed",
      finishedAt,
      stats,
    });
  } catch (error) {
    console.error("Failed to mark sync run as failed", { runId, error });
  }
}
