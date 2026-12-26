import { rmSync } from "node:fs";
import { join } from "node:path";

import { getConfig, getLocalSecret } from "#/config/index.ts";
import { carryOverDatabase } from "@clanki/db/carry-over";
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
import { subscribeAutomationsToRowEvents } from "@clanki/engine/automations/dispatch";
import { automationRunJob } from "@clanki/engine/automations/job";
import { executeAutomationRun, recordAutomationRunFailure } from "@clanki/engine/automations/run";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { stopAllChats } from "#/lib/chats/turns.ts";
import { mailSyncJob } from "@clanki/integrations/mail/job";
import { failInterruptedSyncRuns } from "@clanki/integrations/sync-runs";
import { getMail, startMail, stopMail } from "#/lib/mail.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { flushServerSentry, initServerSentry } from "#/lib/sentry/server.ts";
import { log } from "@clanki/contracts/log";

/**
 * Kept on `globalThis` so a dev-server reload can stop the runner of the previous
 * module version and keep its claim on the data directory.
 */
const holder = globalThis as typeof globalThis & {
  clankiJobRunner?: JobRunner;
  clankiDataLock?: () => void;
};
let started: Promise<void> | undefined;

async function start(migrationsFolder: string): Promise<void> {
  const config = getConfig();
  initServerSentry(config.sentry);

  for (const warning of config.warnings) {
    log.warn(warning);
  }

  ensurePrivateDirectory(config.dataDir);
  holder.clankiDataLock ??= await lockDataDirectory(config.dataDir);
  // Creates it, or refuses to start when others could have read it.
  getLocalSecret(config);
  // The name from before the product was called Clanki.
  await carryOverDatabase(join(config.dataDir, "ontology.db"), config.databaseFile);
  saveServerAddress(config);
  const db = await initDatabase({ file: config.databaseFile, migrationsFolder });
  await loadPhoneAddress(db);
  // Signed the cookies of accounts, which the migrations have removed.
  rmSync(join(config.dataDir, "auth-secret"), { force: true });

  if (holder.clankiJobRunner) {
    await holder.clankiJobRunner.stop(0);
  } else {
    await deleteUnusedLinks(db);
    await failInterruptedSyncRuns();
    await endInterruptedAnswers();
  }

  subscribeAutomationsToRowEvents(captureUnexpectedError);
  await startMail();

  const runner = createJobRunner({
    db,
    handlers: [
      handleJob(automationRunJob, {
        run: (job, context) => executeAutomationRun(job, context, generateStructured),
        onFailed: recordAutomationRunFailure,
      }),
      handleJob(mailSyncJob, {
        run: (job, { signal }) => getMail().runJob(job, signal),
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
  // First, because its jobs would otherwise wait for mail until they are interrupted.
  await stopMail();
  await Promise.all([holder.clankiJobRunner?.stop(), stopAllChats(), cancelAllSignIns()]);
  holder.clankiJobRunner = undefined;
  await flushServerSentry();
  closeDatabase();
  holder.clankiDataLock?.();
  holder.clankiDataLock = undefined;
  started = undefined;
}
