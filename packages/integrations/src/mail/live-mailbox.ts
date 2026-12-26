import { eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Deferred from "effect/Deferred";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Latch from "effect/Latch";
import * as Schedule from "effect/Schedule";
import * as Semaphore from "effect/Semaphore";

import { AppError, isAppError } from "@clanki/contracts/errors";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";
import { integrations } from "@clanki/db/schema";
import { query } from "@clanki/db/service";
import { enqueueJob } from "@clanki/engine/jobs";

import { connectMail, type MailConnection } from "./connection.ts";
import {
  createMailError,
  isMailError,
  NotConnected,
  toMailError,
  type MailError,
} from "./errors.ts";
import { mailSyncJob } from "./job.ts";
import { LoginLimit, type LoginKind } from "./login-limit.ts";
import { MailSettings } from "./settings.ts";
import { findMailbox } from "./store.ts";
import { createReadingState, saveReceivedBytes, syncMailbox } from "./sync.ts";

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

const BACKOFF_FACTOR = 4;

const getBackoff = (count: number) =>
  Math.min(TIMING.firstRetryMs * BACKOFF_FACTOR ** (count - 1), TIMING.maxRetryMs);

const backoff = Schedule.min([
  Schedule.exponential(TIMING.firstRetryMs, BACKOFF_FACTOR),
  Schedule.spaced(TIMING.maxRetryMs),
]);

/** The user has to do something. Until then, mail stops. */
const NEEDS_USER = new Set<string>([
  "mail_key_refused",
  "mail_not_allowed",
  "mail_setup_incomplete",
]);

/** Trying again soon would only repeat these, or make them worse. */
const isRefusal = (error: MailError | null) =>
  error !== null && (NEEDS_USER.has(error.code) || error.code === "mail_limit_reached");

/** These often solve themselves. */
const PASSING = new Set<string>(["mail_unreachable", "mail_message_unreadable"]);

export const createLoginLimitError = ({ name }: MailProvider) =>
  createMailError({
    code: "mail_limit_reached",
    message: `Clanki has signed in to ${name} very often in the last hour, and waits a while so that ${name} does not block it.`,
  });

/** There was no connection, or it was closed on purpose. The next connection starts with a sync. */
class SyncInterrupted extends AppError {
  readonly _tag = "SyncInterrupted";

  constructor() {
    super("The sync was interrupted. Try again.", "sync_interrupted", 503);
  }
}

/** The job was not saved, because the database was busy or full. */
class NotQueued extends Error {
  readonly _tag = "NotQueued";
}

export type LiveMailbox = Effect.Success<ReturnType<typeof createLiveMailbox>>;

/**
 * Keeps one connection to a mailbox for as long as `keep` runs: it waits there for news, and all syncs
 * use it. Each new connection starts with a sync, so nothing that happened in between is missed. News
 * becomes a job, which the job runner hands back to `sync`. The first login counts as `firstLogin`.
 */
export const createLiveMailbox = Effect.fnUntraced(function* (
  integrationId: number,
  firstLogin: LoginKind,
) {
  const { provider, credentials, onError } = yield* MailSettings;
  const logins = yield* LoginLimit;
  const reading = createReadingState();
  /** One sync at a time. */
  const syncs = yield* Semaphore.make(1);
  /** Open while something changed that no job was made for. */
  const news = yield* Latch.make();
  /** Open while the user waits for a connection. */
  const isWanted = yield* Latch.make();

  let connection: MailConnection | null = null;
  /** Whether the current attempt to connect works out. */
  let attempt = yield* Deferred.make<boolean>();
  let isStopping = false;
  /** Why the current connection ended, or the last one. Null once a sync succeeds. */
  let problem: MailError | null = null;
  /** In a row. Only a connection that lasts, or that got past a message, ends the row. */
  let failures = 0;
  let endsSinceSync = 0;
  let nextLogin = firstLogin;
  /** `-Infinity` when the last login was not refused. */
  let refusedAt = -Infinity;
  let isQueued = false;
  let isThorough = true;

  const report = (error: unknown, source: string) =>
    Effect.sync(() => onError(error, { source, integrationId }));

  /** Whose share the next login takes from. Mail goes on when that of the user is used up. */
  const getNextLogin = (now: number) =>
    logins.getWait(nextLogin, now) > 0 ? "automatic" : nextLogin;

  function announce(isConnected: boolean) {
    Deferred.doneUnsafe(attempt, Effect.succeed(isConnected));
    attempt = Deferred.makeUnsafe();
    Latch.closeUnsafe(isWanted);
  }

  /** Makes a job of the news. Without one, nothing else would tell about it. */
  const queueSyncs = Effect.gen(function* () {
    yield* Latch.await(news);
    Latch.closeUnsafe(news);
    // One that waits will see this change too. One that runs may not.
    if (isQueued) {
      return;
    }
    isQueued = true;
    yield* query((db) => enqueueJob(db, mailSyncJob, { integrationId })).pipe(
      Effect.tapDefect((error) => report(error, "mail_sync")),
      Effect.catchDefect((cause) => Effect.fail(new NotQueued("Not queued", { cause }))),
      Effect.retry(backoff),
      Effect.onError(() =>
        Effect.sync(() => {
          isQueued = false;
        }),
      ),
    );
  }).pipe(Effect.forever);

  /** Asks for a sync now and then. Returns when the connection has probably ended unnoticed. */
  const watch = Effect.gen(function* () {
    let lastTick = yield* Clock.currentTimeMillis;
    let lastPoll = lastTick;
    for (;;) {
      yield* Effect.sleep(TIMING.tickMs);
      const now = yield* Clock.currentTimeMillis;
      if (now - lastTick > 3 * TIMING.tickMs) {
        // The computer slept, so the server has probably given up on this connection.
        return null;
      }
      if (now - lastPoll > TIMING.pollMs) {
        lastPoll = now;
        isThorough = true;
        Latch.openUnsafe(news);
      }
      lastTick = now;
    }
  });

  const readKey = (credentialId: string) =>
    credentials.read(credentialId).pipe(
      Effect.catchTag("UnreadableCredentialError", (error) =>
        Effect.andThen(
          report(error, "mail_credentials"),
          Effect.fail(
            createMailError({
              code: "mail_key_refused",
              message: "Clanki can no longer read the stored app password. Enter it again.",
            }),
          ),
        ),
      ),
    );

  /** Connects, and returns when the connection has ended. */
  const useConnection = Effect.gen(function* () {
    const found = yield* findMailbox(integrationId);
    if (!found) {
      return yield* Effect.fail(new NotConnected());
    }
    const { address, credentialId } = found.mailbox;
    const key = yield* readKey(credentialId);
    const login = getNextLogin(yield* Clock.currentTimeMillis);
    nextLogin = "automatic";
    if (!(yield* logins.take(login))) {
      return yield* Effect.fail(createLoginLimitError(provider));
    }
    const used = yield* connectMail({
      provider,
      address,
      key,
      onChange: () => {
        Latch.openUnsafe(news);
      },
      onError: (error, context) => onError(error, { ...context, integrationId }),
    }).pipe(
      Effect.tapError((error) =>
        Effect.map(Clock.currentTimeMillis, (now) => {
          refusedAt = isRefusal(error) ? now : -Infinity;
        }),
      ),
    );

    const connectedAt = yield* Clock.currentTimeMillis;
    const passedBefore = reading.passed;
    connection = used;
    announce(true);
    isThorough = true;
    Latch.openUnsafe(news);
    const reason = yield* Effect.raceAllFirst([used.ended, watch, queueSyncs]).pipe(
      Effect.onExit((exit) => {
        isStopping = Exit.hasInterrupts(exit);
        connection = null;
        // Closing ends the sync that uses it, which has to be over before the bytes are counted.
        const saveBytes = Effect.suspend(() =>
          saveReceivedBytes(integrationId, reading, used.takeReceivedBytes()),
        );
        return Effect.andThen(used.close, Semaphore.withPermit(syncs, saveBytes));
      }),
    );
    problem = reason ?? problem;
    const lastedMs = (yield* Clock.currentTimeMillis) - connectedAt;
    if (reading.passed > passedBefore || lastedMs > TIMING.stableMs) {
      failures = 0;
    }
  }).pipe(Effect.scoped);

  /** Only fails when the mailbox is gone. */
  const tryConnection = useConnection.pipe(
    Effect.catchDefect((error) =>
      Effect.andThen(
        report(error, "mail_connection"),
        Effect.fail(toMailError(undefined, provider)),
      ),
    ),
    Effect.catchIf(isMailError, (error) =>
      Effect.sync(() => {
        problem = error;
        // Not when a connection has ended: who waits by then, waits for the next.
        announce(false);
      }),
    ),
  );

  function getDelay(now: number): number {
    const wait = logins.getWait(getNextLogin(now), now);
    if (wait > 0) {
      return wait;
    }
    return isRefusal(problem) ? TIMING.refusedRetryMs : getBackoff(failures);
  }

  /** The next sync that succeeds removes it again. */
  const saveProblem = (message: string, isBlocked: boolean) =>
    query((db) =>
      db
        .update(integrations)
        .set({ lastSyncError: message, ...(isBlocked ? { status: "error" } : {}) })
        .where(eq(integrations.id, integrationId)),
    ).pipe(Effect.catchDefect((error) => report(error, "mail_connection")));

  /** Never ends by itself, unless the mailbox is gone. Interrupting it closes the connection. */
  const keep = Effect.gen(function* () {
    for (;;) {
      yield* tryConnection;
      failures += 1;
      endsSinceSync += 1;
      const now = yield* Clock.currentTimeMillis;
      if (logins.getWait(getNextLogin(now), now) > 0 && !isRefusal(problem)) {
        problem = createLoginLimitError(provider);
      }
      // Servers and networks drop a connection now and then, which is no news to the user.
      if (problem && (!PASSING.has(problem.code) || endsSinceSync > 2)) {
        yield* saveProblem(problem.message, NEEDS_USER.has(problem.code));
      }
      yield* Effect.raceFirst(Effect.sleep(getDelay(now)), Latch.await(isWanted));
    }
  }).pipe(
    Effect.catchTag("NotConnected", () => Effect.void),
    Effect.ensuring(
      Effect.sync(() => {
        isStopping = true;
        announce(false);
      }),
    ),
  );

  const syncNow = Effect.fnUntraced(function* (isRequested: boolean) {
    isQueued = false;
    const now = yield* Clock.currentTimeMillis;
    const current = connection;
    if (!current) {
      return yield* Effect.fail(new SyncInterrupted());
    }
    const wasThorough = isThorough;
    isThorough = false;
    const run = yield* syncMailbox({
      integrationId,
      connection: current,
      reading,
      isThorough: wasThorough || isRequested,
      isRequested,
      // A message that ends the connection costs a login, which is then one of the user.
      retriesAll: isRequested && logins.getWait("user", now) === 0,
    }).pipe(
      Effect.onError(() =>
        Effect.sync(() => {
          isThorough ||= wasThorough;
        }),
      ),
      Effect.catchCause((cause) => handleFailure(cause, current, isRequested)),
    );
    endsSinceSync = 0;
    problem = null;
    return run;
  });

  const handleFailure = Effect.fnUntraced(function* <E>(
    cause: Cause.Cause<E>,
    current: MailConnection,
    isRequested: boolean,
  ) {
    if (Cause.hasInterrupts(cause)) {
      return yield* Effect.failCause(cause);
    }
    if (isStopping) {
      return yield* Effect.fail(new SyncInterrupted());
    }
    const error = Cause.squash(cause);
    if (isMailError(error)) {
      // Reconnecting decides how long to wait, and then catches up.
      problem = error;
      nextLogin = isRequested ? "user" : nextLogin;
      connection = null;
      yield* current.close;
    } else {
      // The database, or a rule of the entity. The sync stopped before the message it was at, and
      // the job tries again, each time a bit later.
      const reason = isAppError(error) ? ` (${error.message})` : "";
      yield* saveProblem(
        `Clanki could not save new mail${reason}. It tries again by itself, and nothing is lost.`,
        false,
      );
    }
    return yield* Effect.failCause(cause);
  });

  return {
    keep,

    /** Runs after the syncs that were asked for before. */
    sync: (isRequested: boolean) =>
      Semaphore.withPermit(syncs, syncNow(isRequested)).pipe(
        // It may not have had its turn, and then no job would be made for later news.
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            isQueued = false;
          }),
        ),
      ),

    /** Tries now instead of later. Fails with the reason when that does not work. */
    waitUntilConnected: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      if (connection) {
        return;
      }
      if (isStopping) {
        return yield* Effect.fail(toMailError(undefined, provider));
      }
      if (problem && now - refusedAt < TIMING.cooldownMs) {
        return yield* Effect.fail(problem);
      }
      if (logins.getWait("user", now) > 0) {
        return yield* Effect.fail(createLoginLimitError(provider));
      }
      nextLogin = "user";
      Latch.openUnsafe(isWanted);
      if (!(yield* Deferred.await(attempt))) {
        return yield* Effect.fail(problem ?? toMailError(undefined, provider));
      }
    }),
  };
});
