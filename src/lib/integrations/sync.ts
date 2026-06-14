import { and, asc, desc, eq, or } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrationSyncRuns, integrations } from "#/db/schema.ts";
import { deleteRowByExternalKey, upsertRow } from "#/lib/ontology/rows.ts";

import { requireIntegrationContract } from "./registry.ts";
import { ensureIntegrationSchema } from "./schema.ts";
import { IntegrationError, isIntegrationError, isTransientSyncFailure } from "./errors.ts";
import {
  getGmailMessage,
  getGmailProfile,
  GmailHistoryExpiredError,
  listGmailHistoryChanges,
  listGmailMessages,
  mapGmailMessageToEmailRow,
} from "./gmail/api.ts";
import { getGoogleAccessToken } from "./gmail/credentials.ts";
import {
  findGmailIntegrationByAddress,
  refreshIntegrationStatus,
  requireIntegration,
} from "./integrations.ts";
import { parseJsonRecord, stringifyJson } from "./serialize.ts";
import type { IntegrationSyncRunRecord, SyncStats } from "./types.ts";
import { syncRunStatusSchema, syncStatsSchema } from "./types.ts";

async function hasRunningSyncRun(integrationId: number): Promise<boolean> {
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

export type PushSyncSummary = {
  status: "synced" | "skipped" | "ignored";
  integrationId?: number;
};

export async function handleGmailPushNotification(notification: {
  emailAddress: string;
  historyId: string;
}): Promise<PushSyncSummary> {
  const integration = await findGmailIntegrationByAddress(notification.emailAddress);
  if (!integration) {
    return { status: "ignored" };
  }

  if (await hasRunningSyncRun(integration.id)) {
    return { status: "skipped", integrationId: integration.id };
  }

  try {
    await syncIntegration(integration.id, integration.userId, { push: true });
    return { status: "synced", integrationId: integration.id };
  } catch (error) {
    if (isIntegrationError(error) && error.code === "integration_not_connected") {
      return { status: "skipped", integrationId: integration.id };
    }

    console.error(`Push sync failed for integration ${integration.id}:`, error);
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

async function bootstrapGmailSync(
  integrationId: number,
  accessToken: string,
  config: GmailSyncConfig,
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
    } catch {
      stats.errors += 1;
    }
  }

  const profile = await getGmailProfile(accessToken);
  return { stats, cursorAfter: profile.historyId };
}

async function deltaGmailSync(
  integrationId: number,
  accessToken: string,
  cursorBefore: string,
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const changes = await listGmailHistoryChanges(accessToken, cursorBefore);
  const stats = emptyStats();

  for (const messageId of changes.deletedMessageIds) {
    try {
      await deleteGmailMessage(integrationId, messageId, stats);
    } catch {
      stats.errors += 1;
    }
  }

  for (const messageId of changes.addedMessageIds) {
    try {
      await upsertGmailMessage(integrationId, messageId, accessToken, stats);
    } catch {
      stats.errors += 1;
    }
  }

  return { stats, cursorAfter: changes.latestHistoryId };
}

async function syncGmailIntegration(
  integrationId: number,
  userId: string,
  cursorBefore: string | null,
): Promise<{ stats: SyncStats; cursorAfter: string | null }> {
  const accessToken = await getGoogleAccessToken(userId);
  const integration = await requireIntegration(integrationId, userId);
  const contract = requireIntegrationContract(integration.type);
  await ensureIntegrationSchema(contract);
  const config: GmailSyncConfig = {
    maxMessages:
      typeof integration.config.maxMessages === "number" ? integration.config.maxMessages : 50,
    query: typeof integration.config.query === "string" ? integration.config.query : undefined,
  };
  const needsBootstrap = !cursorBefore || integration.contractVersion < contract.version;

  const finishSync = async (result: { stats: SyncStats; cursorAfter: string | null }) => {
    if (integration.contractVersion < contract.version) {
      const db = getDb();
      await db
        .update(integrations)
        .set({ contractVersion: contract.version })
        .where(eq(integrations.id, integrationId));
    }

    return result;
  };

  if (needsBootstrap) {
    return finishSync(await bootstrapGmailSync(integrationId, accessToken, config));
  }

  try {
    return finishSync(await deltaGmailSync(integrationId, accessToken, cursorBefore));
  } catch (error) {
    if (error instanceof GmailHistoryExpiredError) {
      return finishSync(await bootstrapGmailSync(integrationId, accessToken, config));
    }
    throw error;
  }
}

export async function syncIntegration(
  integrationId: number,
  userId: string,
  options: { scheduled?: boolean; push?: boolean } = {},
): Promise<IntegrationSyncRunRecord> {
  const integration = await refreshIntegrationStatus(integrationId, userId);

  if (integration.status === "disconnected") {
    throw new IntegrationError(
      `Integration "${integration.displayName}" is not connected. Authorize Gmail access first.`,
      "integration_not_connected",
      409,
    );
  }

  const db = getDb();
  const startedAt = new Date();
  const cursorBefore = await getLastSyncCursor(integrationId);

  const startedRuns = await db
    .insert(integrationSyncRuns)
    .values({
      integrationId,
      status: "running",
      startedAt,
      stats: stringifyJson(emptyStats()),
      cursorBefore,
    })
    .returning();

  const run = startedRuns.at(0);
  if (!run) {
    throw new IntegrationError("Sync run could not be started", "internal_error", 500);
  }

  try {
    const result = await syncGmailIntegration(integrationId, userId, cursorBefore);

    const finishedAt = new Date();
    const status = result.stats.errors > 0 ? "partial" : "success";

    const completedRuns = await db
      .update(integrationSyncRuns)
      .set({
        status,
        finishedAt,
        stats: stringifyJson(result.stats),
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
      throw new IntegrationError("Sync run could not be completed", "internal_error", 500);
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
        stats: stringifyJson(emptyStats()),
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
      const refreshed = await refreshIntegrationStatus(integrationId, userId);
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
