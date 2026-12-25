import { and, asc, eq, inArray, isNull, lte, or } from "drizzle-orm";

import { getDb } from "#/db/index.ts";
import { integrations } from "#/db/schema.ts";

import type { IntegrationSettings } from "../settings.ts";
import { getGmailProfile, stopGmailMailboxWatch, watchGmailMailbox } from "./api.ts";
import { getGoogleAccessToken } from "./credentials.ts";
import { isGmailPushConfigured } from "./push.ts";

function parseWatchExpiration(expiration: string): Date {
  const millis = Number.parseInt(expiration, 10);
  if (!Number.isFinite(millis)) {
    throw new Error("Gmail watch returned an invalid expiration");
  }
  return new Date(millis);
}

async function persistWatchState(
  integrationId: number,
  gmailAddress: string,
  watchExpiration: Date,
) {
  const db = getDb();
  await db
    .update(integrations)
    .set({
      gmailAddress: gmailAddress.trim().toLowerCase(),
      watchExpiration,
    })
    .where(eq(integrations.id, integrationId));
}

export async function setupGmailWatch(
  integrationId: number,
  userId: string,
  settings: IntegrationSettings,
): Promise<void> {
  const { pubsubTopic } = settings.gmailPush;
  if (!pubsubTopic || !isGmailPushConfigured(settings)) {
    console.warn("Gmail push is not configured; skipping watch setup");
    return;
  }

  const accessToken = await getGoogleAccessToken(userId, settings);
  const profile = await getGmailProfile(accessToken);
  const watch = await watchGmailMailbox(accessToken, pubsubTopic);

  await persistWatchState(
    integrationId,
    profile.emailAddress,
    parseWatchExpiration(watch.expiration),
  );
}

export async function stopGmailWatch(
  integrationId: number,
  userId: string,
  settings: IntegrationSettings,
): Promise<void> {
  try {
    const accessToken = await getGoogleAccessToken(userId, settings);
    await stopGmailMailboxWatch(accessToken);
  } catch (error) {
    console.warn(`Failed to stop Gmail watch for integration ${integrationId}:`, error);
  }

  const db = getDb();
  await db
    .update(integrations)
    .set({
      watchExpiration: null,
    })
    .where(eq(integrations.id, integrationId));
}

export type WatchRenewalSummary = {
  renewed: number;
  skipped: number;
  failed: number;
};

const WATCH_RENEWAL_LEAD_TIME_MS = 2 * 24 * 60 * 60 * 1000;

async function listGmailWatchesToRenew(renewBefore: Date) {
  return getDb()
    .select({ id: integrations.id, userId: integrations.userId })
    .from(integrations)
    .where(
      and(
        eq(integrations.type, "gmail"),
        inArray(integrations.status, ["connected", "error"]),
        or(isNull(integrations.watchExpiration), lte(integrations.watchExpiration, renewBefore)),
      ),
    )
    .orderBy(asc(integrations.createdAt));
}

export async function renewExpiringGmailWatches(
  settings: IntegrationSettings,
): Promise<WatchRenewalSummary> {
  if (!isGmailPushConfigured(settings)) {
    return { renewed: 0, skipped: 0, failed: 0 };
  }

  const renewBefore = new Date(Date.now() + WATCH_RENEWAL_LEAD_TIME_MS);
  const due = await listGmailWatchesToRenew(renewBefore);
  const summary: WatchRenewalSummary = { renewed: 0, skipped: 0, failed: 0 };

  for (const integration of due) {
    try {
      await setupGmailWatch(integration.id, integration.userId, settings);
      summary.renewed += 1;
    } catch (error) {
      settings.onError(error, {
        source: "gmail_watch_renewal",
        integrationId: integration.id,
      });
      summary.failed += 1;
    }
  }

  return summary;
}
