import { getConfig, getLocalSecret } from "#/config/index.ts";
import { closeDatabase, initDatabase } from "@clanki/db";
import { lockDataDirectory } from "@clanki/db/lock";
import { migrationsFolder as sourceMigrations } from "@clanki/db/migrations";
import { ensurePrivateDirectory } from "@clanki/db/private-file";
import { createJobRunner, handleJob, type JobRunner } from "@clanki/engine/jobs";
import { generateStructured } from "#/lib/ai/index.ts";
import { cancelAllSignIns } from "#/lib/ai/sign-in.ts";
import { saveServerAddress } from "#/lib/auth/address.ts";
import { loadPhoneAddress } from "#/lib/auth/phone-address.ts";
import { deleteUnusedLinks } from "#/lib/auth/links.ts";
import { runTailscale, stopTailscaleRetries } from "#/lib/auth/tailscale.ts";
import { subscribeAutomationsToRowEvents } from "@clanki/engine/automations/dispatch";
import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { stopAllChats } from "#/lib/chats/turns.ts";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { runMailSyncJob, stopMailboxes } from "@clanki/integrations/mail/mail-sync";
import { failInterruptedSyncRuns } from "@clanki/integrations/sync-runs";
import { startMail } from "#/lib/mail.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect, startServices, stopServices } from "#/lib/services.ts";
import { flushServerSentry, initServerSentry } from "#/lib/sentry/server.ts";

/**
 * Kept on `globalThis` so a dev-server reload can stop the runner of the previous
 * module version and keep its claim on the data directory.
 */
const holder = globalThis as typeof globalThis & {
  clankiJobRunner?: JobRunner | undefined;
  clankiDataLock?: (() => void) | undefined;
};
let started: Promise<void> | undefined;

async function start(migrationsFolder: string): Promise<void> {
  const config = getConfig();
  initServerSentry(config.sentry);

  ensurePrivateDirectory(config.dataDir);
  holder.clankiDataLock ??= await lockDataDirectory(config.dataDir);
  // Creates it, or refuses to start when others could have read it.
  getLocalSecret(config);
  saveServerAddress(config);
  const db = await initDatabase({ file: config.databaseFile, migrationsFolder });
  await loadPhoneAddress(db);

  // Before the services of the previous version stop, which its jobs use. They close its mailboxes.
  const previousRunner = holder.clankiJobRunner;
  await previousRunner?.stop(0);
  await startServices();
  if (!previousRunner) {
    await deleteUnusedLinks(db);
    await runEffect(failInterruptedSyncRuns);
    await runEffect(endInterruptedAnswers());
  }

  subscribeAutomationsToRowEvents(captureUnexpectedError);
  await runEffect(startMail);

  // The port of this server can be new, and Tailscale can have changed. Phones wait for that, not this.
  runTailscale("check").catch(captureUnexpectedError);

  const runner = createJobRunner({
    db,
    handlers: [
      handleJob(automationRunJob, {
        run: (job, context) => executeAutomationRun(job, context, generateStructured, runEffect),
        onFailed: recordAutomationRunFailure,
      }),
      handleJob(mailSyncJob, {
        run: (job, { signal }) => runEffect(runMailSyncJob(job), { signal }),
      }),
    ],
    onError: captureUnexpectedError,
  });
  holder.clankiJobRunner = runner;
  await runner.start();
}

/** Opens the database, applies migrations and starts background jobs. Later calls share the first. */
export function startRuntime(migrationsFolder = sourceMigrations): Promise<void> {
  started ??= start(migrationsFolder).catch((error: unknown) => {
    started = undefined;
    throw error;
  });
  return started;
}

/** Lets running jobs finish or hands them back for the next start, and stops the assistant. */
export async function stopRuntime(): Promise<void> {
  stopTailscaleRetries();
  // First, because its jobs would otherwise wait for mail until they are interrupted.
  await runEffect(stopMailboxes);
  await Promise.all([holder.clankiJobRunner?.stop(), runEffect(stopAllChats), cancelAllSignIns()]);
  holder.clankiJobRunner = undefined;
  await stopServices();
  await flushServerSentry();
  closeDatabase();
  holder.clankiDataLock?.();
  holder.clankiDataLock = undefined;
  started = undefined;
}
