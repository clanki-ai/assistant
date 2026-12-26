import { eq } from "drizzle-orm";

import { UnreadableCredentialError, type CredentialStore } from "@clanki/db/credentials";
import { getDb } from "@clanki/db";
import { integrations } from "@clanki/db/schema";
import { enqueueJob } from "@clanki/engine/jobs";
import { isAppError, type ReportError } from "@clanki/contracts/errors";

import { connectMail, type MailConnection } from "./connection.ts";
import { MailError, toMailError } from "./errors.ts";
import { mailSyncJob } from "./job.ts";
import type { LoginKind, LoginLimit } from "./login-limit.ts";
import type { MailProblem, MailProvider } from "@clanki/contracts/integrations/mail/provider";
import { findMailbox } from "./store.ts";
import { createReadingState, saveReceivedBytes, syncMailbox } from "./sync.ts";

export type MailSettings = {
  provider: MailProvider;
  credentials: CredentialStore;
  onError: ReportError;
  /** Only for a server in a test. See `ConnectMailOptions`. */
  ca?: string;
  timing?: Partial<typeof TIMING>;
  logins: LoginLimit;
};

const TIMING = {
  /** Grows with every failure in a row, up to the maximum. */
  firstRetryMs: 1_000,
  maxRetryMs: 5 * 60_000,
  /** The delay starts over after a connection that lasted this long. */
  stableMs: 5 * 60_000,
  /** After an answer that trying again soon would only repeat, or make worse. */
  refusedRetryMs: 60 * 60_000,
  /** After a refusal, also the user has to wait this long for the next login with the same key. */
  cooldownMs: 60_000,
  /** In case the server told nothing. */
  pollMs: 15 * 60_000,
  tickMs: 30_000,
};

/** The user has to do something. Until then, mail stops. */
const NEEDS_USER = new Set<MailProblem["code"]>([
  "mail_key_refused",
  "mail_not_allowed",
  "mail_setup_incomplete",
]);

/** Trying again soon would only repeat these, or make them worse. */
const isRefusal = (error: unknown) =>
  error instanceof MailError &&
  (NEEDS_USER.has(error.problem) || error.problem === "mail_limit_reached");

export const createLoginLimitError = ({ name }: MailProvider) =>
  new MailError({
    code: "mail_limit_reached",
    message: `Clanki has signed in to ${name} very often in the last hour, and waits a while so that ${name} does not block it.`,
  });

/** These often solve themselves. */
const PASSING = new Set<MailProblem["code"]>(["mail_unreachable", "mail_message_unreadable"]);

export type LiveMailbox = ReturnType<typeof keepMailbox>;

/**
 * Keeps one connection to a mailbox for as long as the server runs: it waits there for news, and
 * all syncs use it. Each new connection starts with a sync, so nothing that happened in between is
 * missed. News becomes a job, which the job runner hands back to `sync`. The first login counts as
 * `firstLogin`.
 */
export function keepMailbox(
  integrationId: number,
  settings: MailSettings,
  firstLogin: LoginKind = "automatic",
) {
  const { provider, credentials, onError, logins, ca } = settings;
  const timing = { ...TIMING, ...settings.timing };
  const stopping = new AbortController();
  const isStopping = () => stopping.signal.aborted;
  const reading = createReadingState();

  let connection: MailConnection | null = null;
  /** Why the current connection ended, or the last one. Null once a sync succeeds. */
  let problem: MailError | null = null;
  /** In a row. Only a connection that lasts, or that got past a message, ends the row. */
  let failures = 0;
  let endsSinceSync = 0;
  let nextLogin = firstLogin;
  let refusedAt = 0;
  let isQueued = false;
  let queueFailures = 0;
  let isThorough = true;
  let lastSync: Promise<unknown> = Promise.resolve();
  let endPause: (() => void) | undefined;
  let waiting: Array<(connection: MailConnection | null) => void> = [];

  const getBackoff = (count: number) =>
    Math.min(timing.firstRetryMs * 4 ** (count - 1), timing.maxRetryMs);
  const onQueued = () => {
    queueFailures = 0;
  };

  /** Whose share the next login takes from. Mail goes on when that of the user is used up. */
  const getNextLogin = () => (logins.getWait(nextLogin) > 0 ? "automatic" : nextLogin);

  function queueSync() {
    // One that waits will see this change too. One that runs may not.
    if (isQueued || isStopping()) {
      return;
    }
    isQueued = true;
    enqueueJob(getDb(), mailSyncJob, { integrationId }).then(onQueued, (error: unknown) => {
      isQueued = false;
      onError(error, { source: "mail_sync", integrationId });
      // The database was busy or full. Without a job, nothing else would tell about this news.
      queueFailures += 1;
      setTimeout(queueSync, getBackoff(queueFailures)).unref();
    });
  }

  /** Connects, and returns when the connection has ended. */
  async function workWithConnection() {
    const found = await findMailbox(integrationId);
    if (!found) {
      stopping.abort();
      return;
    }
    const { address, credentialId } = found.mailbox;
    const key = await credentials.read(credentialId);
    const login = getNextLogin();
    nextLogin = "automatic";
    if (!(await logins.take(login))) {
      throw createLoginLimitError(provider);
    }
    const { signal } = stopping;
    connection = await connectMail({
      provider,
      address,
      key,
      signal,
      onChange: queueSync,
      ca,
    }).catch((error: unknown) => {
      refusedAt = isRefusal(error) ? Date.now() : 0;
      throw error;
    });
    const used = connection;
    const connectedAt = Date.now();
    const passedBefore = reading.passed;
    announce(connection);
    isThorough = true;
    queueSync();

    let lastTick = Date.now();
    let lastPoll = lastTick;
    const timer = setInterval(() => {
      const now = Date.now();
      if (now - lastTick > 3 * timing.tickMs) {
        // The computer slept, so the server has probably given up on this connection.
        connection?.close();
      } else if (now - lastPoll > timing.pollMs) {
        lastPoll = now;
        isThorough = true;
        queueSync();
      }
      lastTick = now;
    }, timing.tickMs);
    try {
      problem = (await used.ended) ?? problem;
    } finally {
      clearInterval(timer);
      connection = null;
    }
    const lastedMs = Date.now() - connectedAt;
    await lastSync;
    if (reading.passed > passedBefore || lastedMs > timing.stableMs) {
      failures = 0;
    }
    await saveReceivedBytes(integrationId, reading, used.takeReceivedBytes());
  }

  function announce(result: MailConnection | null) {
    for (const resolve of waiting) {
      resolve(result);
    }
    waiting = [];
  }

  function toProblem(error: unknown): MailError {
    if (error instanceof UnreadableCredentialError) {
      onError(error, { source: "mail_credentials", integrationId });
      return new MailError({
        code: "mail_key_refused",
        message: "Clanki can no longer read the stored app password. Enter it again.",
      });
    }
    if (!(error instanceof MailError)) {
      onError(error, { source: "mail_connection", integrationId });
    }
    return toMailError(error, provider);
  }

  async function run() {
    while (!isStopping()) {
      try {
        await workWithConnection();
      } catch (error) {
        problem = toProblem(error);
      }
      if (isStopping()) {
        break;
      }
      announce(null);
      failures += 1;
      endsSinceSync += 1;
      if (logins.getWait(getNextLogin()) > 0 && !isRefusal(problem)) {
        problem = createLoginLimitError(provider);
      }
      // Servers and networks drop a connection now and then, which is no news to the user.
      if (problem && (!PASSING.has(problem.problem) || endsSinceSync > 2)) {
        await saveProblem(problem.message, NEEDS_USER.has(problem.problem));
      }
      await pause(getDelay());
    }
    announce(null);
  }

  function getDelay(): number {
    const wait = logins.getWait(getNextLogin());
    if (wait > 0) {
      return wait;
    }
    return isRefusal(problem) ? timing.refusedRetryMs : getBackoff(failures);
  }

  /** The next sync that succeeds removes it again. */
  async function saveProblem(message: string, isBlocked: boolean) {
    await getDb()
      .update(integrations)
      .set({ lastSyncError: message, ...(isBlocked ? { status: "error" } : {}) })
      .where(eq(integrations.id, integrationId))
      .catch((error: unknown) => onError(error, { source: "mail_connection", integrationId }));
  }

  function pause(ms: number): Promise<void> {
    return new Promise((resolve) => {
      const timer = setTimeout(resolve, ms);
      endPause = () => {
        clearTimeout(timer);
        resolve();
      };
    });
  }

  async function syncNow(isRequested: boolean, signal?: AbortSignal): Promise<number | null> {
    isQueued = false;
    const current = connection;
    if (!current) {
      // A new connection starts with a sync of its own.
      return null;
    }
    const wasThorough = isThorough;
    isThorough = false;
    try {
      const signals = [stopping.signal, ...(signal ? [signal] : [])];
      const runId = await syncMailbox({
        integrationId,
        provider,
        connection: current,
        onError,
        signal: AbortSignal.any(signals),
        reading,
        isThorough: wasThorough || isRequested,
        isRequested,
        // A message that ends the connection costs a login, which is then one of the user.
        retriesAll: isRequested && logins.getWait("user") === 0,
      });
      endsSinceSync = 0;
      problem = null;
      return runId;
    } catch (error) {
      isThorough ||= wasThorough;
      if (isStopping()) {
        return null;
      }
      if (error instanceof MailError) {
        // Reconnecting decides how long to wait, and then catches up.
        problem = error;
        nextLogin = isRequested ? "user" : nextLogin;
        current.close();
        if (!isRequested) {
          return null;
        }
      } else if (!signal?.aborted) {
        // The database, or a rule of the entity. The sync stopped before the message it was at, and
        // the job tries again, each time a bit later.
        const reason = isAppError(error) ? ` (${error.message})` : "";
        await saveProblem(
          `Clanki could not save new mail${reason}. It tries again by itself, and nothing is lost.`,
          false,
        );
      }
      throw error;
    }
  }

  const done = run().catch((error: unknown) => onError(error, { source: "mail_connection" }));

  return {
    /** Runs after the syncs that were asked for before. */
    sync(options: { isRequested: boolean; signal?: AbortSignal }): Promise<number | null> {
      const result = lastSync.then(() => syncNow(options.isRequested, options.signal));
      lastSync = result.catch(() => undefined);
      return result;
    },

    /** Tries now instead of later. Rejects with the reason when that fails. */
    async waitUntilConnected(): Promise<void> {
      if (connection) {
        return;
      }
      if (isStopping()) {
        throw toMailError(undefined, provider);
      }
      if (problem && Date.now() - refusedAt < timing.cooldownMs) {
        throw problem;
      }
      if (logins.getWait("user") > 0) {
        throw createLoginLimitError(provider);
      }
      nextLogin = "user";
      const connected = new Promise<MailConnection | null>((resolve) => {
        waiting.push(resolve);
      });
      endPause?.();
      if (!(await connected)) {
        throw problem ?? toMailError(undefined, provider);
      }
    },

    /** Returns when nothing uses the mailbox or its state any more. */
    async stop(): Promise<void> {
      stopping.abort(new Error("The mailbox is closing"));
      connection?.close();
      endPause?.();
      await done;
      await lastSync;
    },
  };
}
