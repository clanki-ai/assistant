import { eq } from "drizzle-orm";

import { getConfig } from "#/config/index.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";

import { getDb } from "#/db/index.ts";
import { integrations } from "#/db/schema.ts";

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

export async function setupGmailWatch(integrationId: number, userId: string): Promise<void> {
  const { pubsubTopic } = getConfig().gmailPush;
  if (!pubsubTopic || !isGmailPushConfigured()) {
    console.warn("Gmail push is not configured; skipping watch setup");
    return;
  }

  const accessToken = await getGoogleAccessToken(userId);
  const profile = await getGmailProfile(accessToken);
  const watch = await watchGmailMailbox(accessToken, pubsubTopic);

  await persistWatchState(
    integrationId,
    profile.emailAddress,
    parseWatchExpiration(watch.expiration),
  );
}

export async function renewGmailWatch(integrationId: number, userId: string): Promise<void> {
  await setupGmailWatch(integrationId, userId);
}

export async function stopGmailWatch(integrationId: number, userId: string): Promise<void> {
  try {
    const accessToken = await getGoogleAccessToken(userId);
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

export async function renewExpiringGmailWatches(): Promise<WatchRenewalSummary> {
  if (!isGmailPushConfigured()) {
    return { renewed: 0, skipped: 0, failed: 0 };
  }

  const { listGmailIntegrationsNeedingWatchRenewal } = await import("../integrations.ts");
  const renewBefore = new Date(Date.now() + WATCH_RENEWAL_LEAD_TIME_MS);
  const due = await listGmailIntegrationsNeedingWatchRenewal(renewBefore);
  const summary: WatchRenewalSummary = { renewed: 0, skipped: 0, failed: 0 };

  for (const integration of due) {
    try {
      await renewGmailWatch(integration.id, integration.userId);
      summary.renewed += 1;
    } catch (error) {
      captureUnexpectedError(error, {
        source: "gmail_watch_renewal",
        integrationId: integration.id,
      });
      summary.failed += 1;
    }
  }

  return summary;
}
