import { getConfig, getLocalSecret } from "#/config/index.ts";
import { closeDatabase, initDatabase } from "@clanki/db";
import { lockDataDirectory } from "@clanki/db/lock";
import { migrationsFolder as sourceMigrations } from "@clanki/db/migrations";
import { ensurePrivateDirectory } from "@clanki/db/private-file";
import { JobRunner } from "@clanki/engine/jobs";
import { stopAiRequests } from "#/lib/ai/requests.ts";
import { cancelAllSignIns } from "#/lib/ai/sign-in.ts";
import { saveServerAddress } from "#/lib/auth/address.ts";
import { loadPhoneAddress } from "#/lib/auth/phone-address.ts";
import { deleteUnusedLinks } from "#/lib/auth/links.ts";
import { runTailscale, stopTailscaleRetries } from "#/lib/auth/tailscale.ts";
import { subscribeAutomationsToRowEvents } from "@clanki/engine/automations/dispatch";
import { endInterruptedAnswers } from "#/lib/chats/store.ts";
import { stopAllChats } from "#/lib/chats/turns.ts";
import { stopMailboxes } from "@clanki/integrations/mail/mail-sync";
import { failInterruptedSyncRuns } from "@clanki/integrations/sync-runs";
import { startMail } from "#/lib/mail.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { runEffect, startServices, stopServices } from "#/lib/services.ts";
import { flushServerSentry, initServerSentry } from "#/lib/sentry/server.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** Kept on `globalThis` so a dev-server reload knows that this process already started. */
const holder = globalThis as typeof globalThis & {
  clankiHasStarted?: boolean;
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
  await initDatabase({ file: config.databaseFile, migrationsFolder });

  await startServices();
  await runEffect(loadPhoneAddress);
  if (holder.clankiHasStarted) {
    // A reload that did not replace the services. The jobs of replaced ones have stopped with them.
    await runEffect(JobRunner.use((runner) => runner.stop(0)));
  } else {
    await runEffect(deleteUnusedLinks);
    await runEffect(failInterruptedSyncRuns);
    await runEffect(endInterruptedAnswers());
  }

  subscribeAutomationsToRowEvents(captureUnexpectedError);
  await runEffect(startMail);

  // The port of this server can be new, and Tailscale can have changed. Phones wait for that, not this.
  runEffect(runTailscale("check")).catch(captureUnexpectedError);

  // Last, because the cleanup above would mark the work of a job as interrupted.
  await runEffect(JobRunner.use((runner) => runner.start));
  holder.clankiHasStarted = true;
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
  await runEffect(stopTailscaleRetries);
  // First, because its jobs would otherwise wait for mail until they are interrupted.
  await runEffect(stopMailboxes);
  await Promise.all([
    runEffect(JobRunner.use((runner) => runner.stop(STOP_LIMITS.jobs))),
    runEffect(stopAllChats),
    runEffect(stopAiRequests),
    runEffect(cancelAllSignIns),
  ]);
  await stopServices();
  await flushServerSentry();
  closeDatabase();
  holder.clankiDataLock?.();
  holder.clankiDataLock = undefined;
  holder.clankiHasStarted = false;
  started = undefined;
}
