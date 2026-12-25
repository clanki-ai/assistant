import { and, asc, desc, eq, or } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationSyncRuns, integrations } from "#/db/schema.ts";
import { deleteRowByExternalKey, findExternalRowId, upsertRow } from "#/lib/ontology/rows.ts";
import { withRowWriteContextAsync } from "#/lib/ontology/write-context.ts";

import { requireIntegrationContract } from "./registry.ts";
import { ensureIntegrationSchema } from "./schema.ts";
import { parseJsonRecord } from "#/lib/zod/json.ts";
import { AppError, isAppError } from "#/lib/errors.ts";
import { isSyncAlreadyRunningError, isTransientSyncFailure } from "./errors.ts";
import { hasRunningSyncRun, recoverStaleSyncRuns } from "./sync-runs.ts";
import { shouldBootstrapGmailSync } from "./sync-policy.ts";
import {
  getGmailMessage,
  getGmailProfile,
  GmailHistoryExpiredError,
  listGmailHistoryChanges,
  listGmailMessageIds,
  listGmailMessages,
  mapGmailMessageToEmailRow,
} from "./gmail/api.ts";
import { getGoogleAccessToken } from "./gmail/credentials.ts";
import {
  findGmailIntegrationByAddress,
  refreshIntegrationStatus,
  requireIntegration,
} from "./integrations.ts";
import type { IntegrationSettings } from "./settings.ts";
import type { IntegrationSyncRunRecord, SyncStats } from "./types.ts";
import { syncRunStatusSchema, syncStatsSchema } from "./types.ts";

export type PushSyncSummary = {
  status: "synced" | "skipped" | "ignored";
  integrationId?: number;
  reason?: "unknown_mailbox" | "sync_in_progress" | "not_connected";
  stats?: SyncStats;
};

export async function handleGmailPushNotification(
  notification: {
    emailAddress: string;
    historyId: string;
  },
  settings: IntegrationSettings,
): Promise<PushSyncSummary> {
  const integration = await findGmailIntegrationByAddress(notification.emailAddress);
  if (!integration) {
    return { status: "ignored", reason: "unknown_mailbox" };
  }

  await recoverStaleSyncRuns(integration.id);

  if (await hasRunningSyncRun(integration.id)) {
    return {
      status: "skipped",
      integrationId: integration.id,
      reason: "sync_in_progress",
    };
  }

  try {
    const run = await syncIntegration(integration.id, integration.userId, settings, {
      push: true,
      pushHistoryId: notification.historyId,
    });
    return {
      status: "synced",
      integrationId: integration.id,
      stats: run.stats,
    };
  } catch (error) {
    if (isAppError(error) && error.code === "integration_not_connected") {
      return {
        status: "skipped",
        integrationId: integration.id,
        reason: "not_connected",
      };
    }

    if (isAppError(error) && error.code === "sync_in_progress") {
      return {
        status: "skipped",
        integrationId: integration.id,
        reason: "sync_in_progress",
      };
    }

    settings.onError(error, {
      source: "gmail_push_sync",
      integrationId: integration.id,
    });
    throw error;
  }
}

function toSyncRunRecord(row: typeof integrationSyncRuns.$inferSelect): IntegrationSyncRunRecord {
  const stats = syncStatsSchema.safeParse(parseJsonRecord(row.stats));
  const status = syncRunStatusSchema.parse(row.status);
  return {
    id: row.id,
    integrationId: row.integrationId,
    status,
    startedAt: row.startedAt,
    finishedAt: row.finishedAt,
    stats: stats.success
      ? stats.data
      : { fetched: 0, inserted: 0, updated: 0, deleted: 0, skipped: 0, errors: 0 },
    cursorBefore: row.cursorBefore,
    cursorAfter: row.cursorAfter,
  };
}

export async function listIntegrationSyncRuns(
  integrationId: number,
  userId: string,
): Promise<IntegrationSyncRunRecord[]> {
  await requireIntegration(integrationId, userId);

  const db = getDb();
  const rows = await db
    .select()
    .from(integrationSyncRuns)
    .where(eq(integrationSyncRuns.integrationId, integrationId))
    .orderBy(asc(integrationSyncRuns.startedAt));

  return rows.map(toSyncRunRecord);
}

const emptyStats = (): SyncStats => ({
  fetched: 0,
  inserted: 0,
  updated: 0,
  deleted: 0,
  skipped: 0,
  errors: 0,
});

async function getLastSyncCursor(integrationId: number): Promise<string | null> {
  const db = getDb();
  const runs = await db
    .select()
    .from(integrationSyncRuns)
    .where(
      and(
        eq(integrationSyncRuns.integrationId, integrationId),
        or(eq(integrationSyncRuns.status, "success"), eq(integrationSyncRuns.status, "partial")),
      ),
    )
    .orderBy(desc(integrationSyncRuns.finishedAt))
    .limit(1);

  return runs.at(0)?.cursorAfter ?? null;
}

type GmailSyncConfig = {
  maxMessages: number;
  query?: string;
};

async function upsertGmailMessage(
  integrationId: number,
  messageId: string,
  accessToken: string,
  stats: SyncStats,
) {
  const message = await getGmailMessage(accessToken, messageId);
  if (!message) {
    stats.skipped += 1;
    return;
  }

  stats.fetched += 1;
  const mapped = mapGmailMessageToEmailRow(message);
  const result = await upsertRow("email", mapped.values, {
    integrationId,
    externalKind: "message",
    externalId: mapped.externalId,
  });

  if (result.created) {
    stats.inserted += 1;
  } else {
    stats.updated += 1;
  }
}

async function deleteGmailMessage(integrationId: number, messageId: string, stats: SyncStats) {
  const deleted = await deleteRowByExternalKey("email", {
    integrationId,
    externalKind: "message",
    externalId: messageId,
  });

  if (deleted) {
    stats.deleted += 1;
  } else {
    stats.skipped += 1;
  }
}

/** The sync goes on without this message, so nothing else tells what happened to it. */
function reportFailedMessage(
  error: unknown,
  integrationId: number,
  messageId: string,
  { onError }: IntegrationSettings,
) {
  onError(new Error("A Gmail message could not be synced", { cause: error }), {
    source: "gmail_sync",
    integrationId,
    messageId,
  });
}

async function bootstrapGmailSync(
  integrationId: number,
  accessToken: string,
  config: GmailSyncConfig,
  settings: IntegrationSettings,
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const messages = await listGmailMessages(accessToken, {
    maxMessages: config.maxMessages,
    query: config.query,
  });
  const stats = emptyStats();
  stats.fetched = messages.length;

  for (const message of messages) {
    try {
      const mapped = mapGmailMessageToEmailRow(message);
      const result = await upsertRow("email", mapped.values, {
        integrationId,
        externalKind: "message",
        externalId: mapped.externalId,
      });

      if (result.created) {
        stats.inserted += 1;
      } else {
        stats.updated += 1;
      }
    } catch (error) {
      stats.errors += 1;
      reportFailedMessage(error, integrationId, message.id, settings);
    }
  }

  const profile = await getGmailProfile(accessToken);
  return { stats, cursorAfter: profile.historyId };
}

async function deltaGmailSync(
  integrationId: number,
  accessToken: string,
  cursorBefore: string,
  settings: IntegrationSettings,
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const changes = await listGmailHistoryChanges(accessToken, cursorBefore);
  const stats = emptyStats();

  for (const messageId of changes.deletedMessageIds) {
    try {
      await deleteGmailMessage(integrationId, messageId, stats);
    } catch (error) {
      stats.errors += 1;
      reportFailedMessage(error, integrationId, messageId, settings);
    }
  }

  for (const messageId of changes.addedMessageIds) {
    try {
      await upsertGmailMessage(integrationId, messageId, accessToken, stats);
    } catch (error) {
      stats.errors += 1;
      reportFailedMessage(error, integrationId, messageId, settings);
    }
  }

  return { stats, cursorAfter: changes.latestHistoryId };
}

const RECENT_MESSAGE_RECONCILE_LIMIT = 10;
const PUSH_RECONCILE_FULL_FETCH_LIMIT = 5;

async function reconcileRecentGmailMessages(
  integrationId: number,
  accessToken: string,
  deltaResult: { stats: SyncStats; cursorAfter: string | null },
  settings: IntegrationSettings,
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const messageIds = await listGmailMessageIds(accessToken, {
    maxMessages: RECENT_MESSAGE_RECONCILE_LIMIT,
  });
  const stats = { ...deltaResult.stats };
  let fullFetches = 0;

  for (const messageId of messageIds) {
    if (fullFetches >= PUSH_RECONCILE_FULL_FETCH_LIMIT) {
      break;
    }

    const existingRowId = await findExternalRowId({
      integrationId,
      externalKind: "message",
      externalId: messageId,
    });
    if (existingRowId !== null) {
      continue;
    }

    try {
      await upsertGmailMessage(integrationId, messageId, accessToken, stats);
      fullFetches += 1;
    } catch (error) {
      stats.errors += 1;
      reportFailedMessage(error, integrationId, messageId, settings);
    }
  }

  const profile = await getGmailProfile(accessToken);
  return {
    stats,
    cursorAfter: profile.historyId,
  };
}

async function syncGmailIntegration(
  integrationId: number,
  userId: string,
  cursorBefore: string | null,
  settings: IntegrationSettings,
  options: { push?: boolean; pushHistoryId?: string } = {},
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const accessToken = await getGoogleAccessToken(userId, settings);
  let integration = await requireIntegration(integrationId, userId);
  const contract = requireIntegrationContract(integration.type);
  await ensureIntegrationSchema(contract);

  if (integration.contractVersion < contract.version) {
    const db = getDb();
    await db
      .update(integrations)
      .set({ contractVersion: contract.version })
      .where(eq(integrations.id, integrationId));
    integration = { ...integration, contractVersion: contract.version };
  }

  const config: GmailSyncConfig = {
    maxMessages:
      typeof integration.config.maxMessages === "number" ? integration.config.maxMessages : 50,
    query: typeof integration.config.query === "string" ? integration.config.query : undefined,
  };
  const needsBootstrap = shouldBootstrapGmailSync(cursorBefore);

  if (needsBootstrap) {
    return bootstrapGmailSync(integrationId, accessToken, config, settings);
  }

  if (!cursorBefore) {
    throw new AppError("Sync cursor missing after bootstrap check", "internal_error", 500);
  }

  try {
    const deltaResult = await deltaGmailSync(integrationId, accessToken, cursorBefore, settings);
    const shouldReconcileRecentMessages = options.push === true && deltaResult.stats.inserted === 0;

    if (shouldReconcileRecentMessages) {
      return reconcileRecentGmailMessages(integrationId, accessToken, deltaResult, settings);
    }

    return deltaResult;
  } catch (error) {
    if (error instanceof GmailHistoryExpiredError) {
      if (options.push === true) {
        return reconcileRecentGmailMessages(
          integrationId,
          accessToken,
          {
            stats: emptyStats(),
            cursorAfter: cursorBefore,
          },
          settings,
        );
      }

      return bootstrapGmailSync(integrationId, accessToken, config, settings);
    }
    throw error;
  }
}

export async function syncIntegration(
  integrationId: number,
  userId: string,
  settings: IntegrationSettings,
  options: { scheduled?: boolean; push?: boolean; pushHistoryId?: string } = {},
): Promise<IntegrationSyncRunRecord> {
  await recoverStaleSyncRuns(integrationId);

  const integration = await refreshIntegrationStatus(integrationId, userId, settings);

  if (integration.status === "disconnected") {
    throw new AppError(
      `Integration "${integration.displayName}" is not connected. Authorize Gmail access first.`,
      "integration_not_connected",
      409,
    );
  }

  const db = getDb();
  const startedAt = new Date();
  const cursorBefore = await getLastSyncCursor(integrationId);

  let run: typeof integrationSyncRuns.$inferSelect;
  try {
    const startedRuns = await db
      .insert(integrationSyncRuns)
      .values({
        integrationId,
        status: "running",
        startedAt,
        stats: JSON.stringify(emptyStats()),
        cursorBefore,
      })
      .returning();

    const startedRun = startedRuns.at(0);
    if (!startedRun) {
      throw new AppError("Sync run could not be started", "internal_error", 500);
    }
    run = startedRun;
  } catch (error) {
    if (isSyncAlreadyRunningError(error)) {
      throw new AppError("A sync is already running for this integration", "sync_in_progress", 409);
    }
    throw error;
  }

  try {
    const result = await withRowWriteContextAsync(
      {
        source: {
          type: "integration",
          userId,
          integrationId,
          syncRunId: run.id,
        },
      },
      () => syncGmailIntegration(integrationId, userId, cursorBefore, settings, options),
    );

    const finishedAt = new Date();
    const status = result.stats.errors > 0 ? "partial" : "success";

    const completedRuns = await db
      .update(integrationSyncRuns)
      .set({
        status,
        finishedAt,
        stats: JSON.stringify(result.stats),
        cursorAfter: result.cursorAfter,
      })
      .where(eq(integrationSyncRuns.id, run.id))
      .returning();

    await db
      .update(integrations)
      .set({
        lastSyncAt: finishedAt,
        lastSyncError: null,
        status: "connected",
      })
      .where(eq(integrations.id, integrationId));

    const completed = completedRuns.at(0);
    if (!completed) {
      throw new AppError("Sync run could not be completed", "internal_error", 500);
    }

    return toSyncRunRecord(completed);
  } catch (error) {
    const finishedAt = new Date();
    const message = error instanceof Error ? error.message : "Sync failed";

    await db
      .update(integrationSyncRuns)
      .set({
        status: "failed",
        finishedAt,
        stats: JSON.stringify(emptyStats()),
      })
      .where(eq(integrationSyncRuns.id, run.id));

    const keepBackgroundRetry =
      (options.scheduled === true || options.push === true) && isTransientSyncFailure(error);

    if (keepBackgroundRetry) {
      await db
        .update(integrations)
        .set({
          lastSyncError: message,
          status: "connected",
        })
        .where(eq(integrations.id, integrationId));
    } else if (options.scheduled === true) {
      const refreshed = await refreshIntegrationStatus(integrationId, userId, settings);
      await db
        .update(integrations)
        .set({
          lastSyncError: message,
          status: refreshed.status === "connected" ? "error" : refreshed.status,
        })
        .where(eq(integrations.id, integrationId));
    } else {
      await db
        .update(integrations)
        .set({
          lastSyncError: message,
          status: "error",
        })
        .where(eq(integrations.id, integrationId));
    }

    throw error;
  }
}
