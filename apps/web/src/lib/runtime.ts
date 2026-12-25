import { join } from "node:path";

import { getConfig } from "#/config/index.ts";
import { carryOverDatabase } from "#/db/carry-over.ts";
import { closeDatabase, initDatabase } from "#/db/index.ts";
import { lockDataDirectory } from "#/db/lock.ts";
import { createJobRunner, handleJob, type JobRunner, type Schedule } from "#/jobs/index.ts";
import { generateStructured } from "#/lib/ai/index.ts";
import { cancelAllSignIns } from "#/lib/ai/sign-in.ts";
import { subscribeAutomationsToRowEvents } from "#/lib/automations/dispatch.ts";
import { automationRunJob } from "#/lib/automations/job.ts";
import { executeAutomationRun, recordAutomationRunFailure } from "#/lib/automations/run.ts";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { stopAllChats } from "#/lib/chats/turns.ts";
import { getIntegrationSettings } from "#/lib/integration-settings.ts";
import { gmailSyncJob } from "#/lib/integrations/gmail/sync-job.ts";
import { renewExpiringGmailWatches } from "#/lib/integrations/gmail/watch.ts";
import { failInterruptedSyncRuns } from "#/lib/integrations/sync-runs.ts";
import { handleGmailPushNotification } from "#/lib/integrations/sync.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { flushServerSentry, initServerSentry } from "#/lib/sentry/server.ts";

const WATCH_RENEWAL_HOUR_UTC = 6;

const gmailWatchRenewal: Schedule = {
  name: "gmail-watch-renewal",
  next: (after) => {
    const next = new Date(after);
    next.setUTCHours(WATCH_RENEWAL_HOUR_UTC, 0, 0, 0);
    if (next <= after) {
      next.setUTCDate(next.getUTCDate() + 1);
    }
    return next;
  },
  run: async () => {
    await renewExpiringGmailWatches(getIntegrationSettings());
  },
};

/**
 * Kept on `globalThis` so a dev-server reload can stop the runner of the previous
 * module version and keep its claim on the data directory.
 */
const holder = globalThis as typeof globalThis & {
  ontologyJobRunner?: JobRunner;
  ontologyDataLock?: () => void;
};
let started: Promise<void> | undefined;

async function start(migrationsFolder: string): Promise<void> {
  const config = getConfig();
  initServerSentry(config.sentry);

  holder.ontologyDataLock ??= await lockDataDirectory(config.dataDir);
  // The name from before the product was called Clanki.
  await carryOverDatabase(join(config.dataDir, "ontology.db"), config.databaseFile);
  const db = await initDatabase({ file: config.databaseFile, migrationsFolder });

  if (holder.ontologyJobRunner) {
    await holder.ontologyJobRunner.stop(0);
  } else {
    await failInterruptedSyncRuns();
    await endInterruptedAnswers();
  }

  subscribeAutomationsToRowEvents(captureUnexpectedError);

  const runner = createJobRunner({
    db,
    handlers: [
      handleJob(automationRunJob, {
        run: (job, context) => executeAutomationRun(job, context, generateStructured),
        onFailed: recordAutomationRunFailure,
      }),
      handleJob(gmailSyncJob, {
        run: async (message) => {
          const result = await handleGmailPushNotification(message, getIntegrationSettings());
          console.info("Gmail sync job processed", { historyId: message.historyId, result });
        },
      }),
    ],
    schedules: [gmailWatchRenewal],
    onError: captureUnexpectedError,
  });
  holder.ontologyJobRunner = runner;
  await runner.start();
}

/** Opens the database, applies migrations and starts background jobs. Later calls share the first. */
export function startRuntime(
  migrationsFolder = join(import.meta.dirname, "../../drizzle"),
): Promise<void> {
  started ??= start(migrationsFolder).catch((error: unknown) => {
    started = undefined;
    throw error;
  });
  return started;
}

/** Lets running jobs finish or hands them back for the next start, and stops the assistant. */
export async function stopRuntime(): Promise<void> {
  await Promise.all([holder.ontologyJobRunner?.stop(), stopAllChats(), cancelAllSignIns()]);
  holder.ontologyJobRunner = undefined;
  await flushServerSentry();
  closeDatabase();
  holder.ontologyDataLock?.();
  holder.ontologyDataLock = undefined;
  started = undefined;
}
