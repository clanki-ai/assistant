import { getConfig, getLocalSecret } from "#/config/index.ts";
import { loadSettings } from "#/config/settings.ts";
import {
  closeDatabase,
  ensurePrivateDirectory,
  initDatabase,
  lockDataDirectory,
  migrationsFolder,
} from "@clanki/db/startup";
import { Automations } from "@clanki/engine/automations";
import { JobRunner } from "@clanki/engine/jobs";
import { Workflows } from "@clanki/engine/workflows";
import { stopAiRequests } from "#/lib/ai/requests.ts";
import { cancelAllInstalls } from "#/lib/ai/install.ts";
import { cancelAllSignIns } from "#/lib/ai/sign-in.ts";
import { startAutomaticUpdates } from "#/lib/automatic-updates.ts";
import { forgetServerAddress } from "#/lib/server-address.ts";
import { deleteUnusedLinks } from "#/lib/auth/index.ts";
import { applyTimeZone } from "#/lib/time-zone.ts";
import { runTailscale } from "#/lib/tailscale.ts";
import type { AnswerDevice } from "#/lib/connect/relay-socket.ts";
import { startConnect, stopConnect } from "#/lib/connect/service.ts";
import { cleanUpChats, startDeliveringMessages, stopAllChats } from "#/lib/chats/index.ts";
import {
  failInterruptedSyncRuns,
  stopIntegrations,
  updateIntegrationTables,
} from "@clanki/integrations";
import { readMissingLabels } from "@clanki/mcp/servers";
import { createMissingLinkIndexes } from "@clanki/ontology/links";
import { startIntegrations } from "#/lib/integrations.ts";
import { captureUnexpectedError } from "#/lib/sentry/capture.ts";
import { tellParent } from "#/lib/parent.ts";
import { runEffect, startServices, stopServices } from "#/lib/services.ts";
import { flushServerSentry, initServerSentry } from "#/lib/sentry/server.ts";
import { STOP_LIMITS } from "#/lib/stop-limits.ts";

/** Kept on `globalThis` so a dev-server reload knows that this process already started. */
const holder = globalThis as typeof globalThis & {
  clankiHasStarted?: boolean;
  clankiDataLock?: (() => void) | undefined;
};
let started: Promise<void> | undefined;

async function start(answerDevice: AnswerDevice): Promise<void> {
  const config = getConfig();
  initServerSentry(config.sentry);

  ensurePrivateDirectory(config.dataDir);
  if (!holder.clankiDataLock) {
    holder.clankiDataLock = await lockDataDirectory(config.dataDir);
    forgetServerAddress(config);
  }
  // Creates it, or refuses to start when others could have read it.
  getLocalSecret(config);
  // These can take long after an update. Whoever started this server then knows that it still works.
  tellParent("migrating");
  await initDatabase({ file: config.databaseFile, migrationsFolder });

  await startServices();
  // Refuses to start with a damaged file, instead of failing later in the background.
  await runEffect(loadSettings);
  await runEffect(applyTimeZone);
  await runEffect(createMissingLinkIndexes);
  await runEffect(updateIntegrationTables);
  tellParent("migrated");
  if (holder.clankiHasStarted) {
    // A reload that did not replace the services. The jobs of replaced ones have stopped with them.
    await runEffect(JobRunner.use((runner) => runner.stop(0)));
    await runEffect(Workflows.use((workflows) => workflows.stop(0)));
  } else {
    await runEffect(deleteUnusedLinks);
    await runEffect(failInterruptedSyncRuns);
    await runEffect(cleanUpChats);
  }

  await runEffect(startIntegrations);

  // The port of this server can be new, and Tailscale can have changed. Phones wait for that, not this.
  runEffect(runTailscale("check")).catch(captureUnexpectedError);

  // It waits for the servers of others.
  runEffect(readMissingLabels).catch(captureUnexpectedError);

  await runEffect(startConnect(answerDevice));

  // Last, because the cleanup above would mark the work of a job as interrupted.
  await runEffect(JobRunner.use((runner) => runner.start));
  await runEffect(Workflows.use((workflows) => workflows.start));
  await runEffect(Automations.use((automations) => automations.start));
  await runEffect(startDeliveringMessages);
  await runEffect(startAutomaticUpdates);
  holder.clankiHasStarted = true;
}

export function startRuntime(answerDevice: AnswerDevice): Promise<void> {
  started ??= start(answerDevice).catch((error: unknown) => {
    started = undefined;
    throw error;
  });
  return started;
}

export async function stopRuntime(): Promise<void> {
  // The port already refuses requests by now, and the devices could otherwise begin new work.
  await runEffect(stopConnect);
  // Before the jobs, which would otherwise wait for mail until they are interrupted.
  await runEffect(stopIntegrations);
  await runEffect(Automations.use((automations) => automations.stop));
  await Promise.all([
    runEffect(JobRunner.use((runner) => runner.stop(STOP_LIMITS.jobs))),
    runEffect(Workflows.use((workflows) => workflows.stop(STOP_LIMITS.jobs))),
    runEffect(stopAllChats),
    runEffect(stopAiRequests),
    runEffect(cancelAllSignIns),
    runEffect(cancelAllInstalls),
  ]);
  await stopServices();
  await flushServerSentry();
  closeDatabase();
  holder.clankiDataLock?.();
  holder.clankiDataLock = undefined;
  holder.clankiHasStarted = false;
  started = undefined;
}
