import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import type { AppError } from "@clanki/contracts/errors";
import type { ConnectIcloudInput } from "@clanki/contracts/integrations/icloud";
import type { ConnectMailboxInput } from "@clanki/contracts/integrations/mail/types";
import type { IntegrationType } from "@clanki/contracts/integrations/types";
import type { EntityQueries } from "@clanki/db/entity-queries";
import type { Db } from "@clanki/db/service";
import { handleJob } from "@clanki/engine/jobs";

import { gmailContract } from "./contracts/gmail.ts";
import { icloudContactsContract, icloudEventsContract } from "./contracts/icloud.ts";
import type { IntegrationContract } from "./contracts/types.ts";
import {
  connectIcloud,
  disconnectIcloud,
  IcloudSync,
  startIcloud,
  stopIcloud,
  syncIcloud,
} from "./icloud/icloud-sync.ts";
import { requireIntegration } from "./integrations.ts";
import { MailServer } from "./mail/connection.ts";
import { mailSyncJob } from "./mail/job.ts";
import { LoginLimit } from "./mail/login-limit.ts";
import {
  connectMailbox,
  disconnectMailbox,
  MailSync,
  runMailSyncJob,
  startMailboxes,
  stopMailboxes,
  syncMailboxNow,
} from "./mail/mail-sync.ts";
import { updateIntegrationTable } from "./schema.ts";
import type { IntegrationSettings } from "./settings.ts";

export { listIntegrations, requireIntegration } from "./integrations.ts";
export { IntegrationSettings } from "./settings.ts";
export { failInterruptedSyncRuns } from "./sync-runs.ts";
/** Only iCloud has calendars, and lets the user choose what to import. */
export {
  chooseCalendar,
  chooseIcloudPart,
  findIcloudParts,
  listIcloudCalendars,
  startIcloud,
  type IcloudSync,
} from "./icloud/icloud-sync.ts";
/** What the AI and automations can do in those calendars. */
export {
  callIcloudTool,
  canCallIcloudToolAgain,
  describeIcloudTool,
  findIcloudTools,
} from "./icloud/tools.ts";

/** Begins no work: that is for `startIntegrations`. */
export const integrationsLayer = Layer.mergeAll(
  LoginLimit.layer,
  MailServer.layer,
  MailSync.layer,
  IcloudSync.layer,
);

export type IntegrationServices =
  | Db
  | EntityQueries
  | IntegrationSettings
  | Layer.Success<typeof integrationsLayer>;

type Work<A> = Effect.Effect<A, AppError & { readonly _tag: string }, IntegrationServices>;

type Integration<Input> = {
  /** The tables that it fills. */
  contracts: IntegrationContract[];
  /** Answers with the ID of the integration. */
  connect: (userId: string, input: Input) => Work<number>;
  disconnect: (id: number) => Work<void>;
  sync: (id: number) => Work<void>;
  start: Effect.Effect<void, never, IntegrationServices>;
  stop: Effect.Effect<void, never, IntegrationServices>;
};

type ConnectInputs = { gmail: ConnectMailboxInput; icloud: ConnectIcloudInput };

const integrations: { [Type in IntegrationType]: Integration<ConnectInputs[Type]> } = {
  gmail: {
    contracts: [gmailContract],
    connect: connectMailbox,
    disconnect: disconnectMailbox,
    sync: syncMailboxNow,
    start: startMailboxes,
    stop: stopMailboxes,
  },
  icloud: {
    contracts: [icloudEventsContract, icloudContactsContract],
    connect: connectIcloud,
    disconnect: disconnectIcloud,
    sync: syncIcloud,
    start: startIcloud,
    stop: stopIcloud,
  },
};
const all = Object.values(integrations);

export const integrationJobs = [handleJob(mailSyncJob, { run: runMailSyncJob })];

export const connectIntegration = Effect.fnUntraced(function* <Type extends IntegrationType>(
  userId: string,
  input: ConnectInputs[Type] & { type: Type },
) {
  const id = yield* integrations[input.type].connect(userId, input);
  return yield* requireIntegration(id, userId);
});

export const disconnectIntegration = Effect.fnUntraced(function* (id: number, userId: string) {
  const { type } = yield* requireIntegration(id, userId);
  yield* integrations[type].disconnect(id);
  return yield* requireIntegration(id, userId);
});

export const syncIntegration = Effect.fnUntraced(function* (id: number, userId: string) {
  const { type } = yield* requireIntegration(id, userId);
  yield* integrations[type].sync(id);
});

export const updateIntegrationTables = Effect.forEach(
  all.flatMap(({ contracts }) => contracts),
  updateIntegrationTable,
  { discard: true },
);

export const startIntegrations = Effect.forEach(all, ({ start }) => start, { discard: true });

export const stopIntegrations = Effect.forEach(all, ({ stop }) => stop, { discard: true });
