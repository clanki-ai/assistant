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
import { topics } from "@clanki/contracts/topics";
import { integrations } from "@clanki/db/schema";
import { announce } from "@clanki/db/changes";
import { query } from "@clanki/db/service";
import { enqueueJob } from "@clanki/engine/jobs";

import { IntegrationSettings } from "../settings.ts";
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
import { findMailbox } from "./store.ts";
import { createReadingState, saveReceivedBytes, syncMailbox } from "./sync.ts";

const TIMING = {
  firstRetryMs: 1_000,
  maxRetryMs: 5 * 60_000,
  /** The delay starts over after a connection that lasted this long. */
  stableMs: 5 * 60_000,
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

const NEEDS_USER = new Set<string>([
  "mail_key_refused",
  "mail_not_allowed",
  "mail_setup_incomplete",
]);

/** Trying again soon would only repeat these, or make them worse. */
const isRefusal = (error: MailError) =>
  NEEDS_USER.has(error.code) || error.code === "mail_limit_reached";

const PASSING = new Set<string>(["mail_unreachable", "mail_message_unreadable"]);

export const createLoginLimitError = ({ name }: MailProvider) =>
  createMailError({
    code: "mail_limit_reached",
    message: `Clanki has signed in to ${name} very often in the last hour, and waits a while so that ${name} does not block it.`,
  });

class SyncInterrupted extends AppError {
  readonly _tag = "SyncInterrupted";

  constructor() {
    super("Clanki was interrupted while it checked your mail. Try again.", "sync_interrupted", 503);
  }
}

class NotQueued extends Error {
  readonly _tag = "NotQueued";
}

/** One try to sign in. Whoever asked for a sync waits for its outcome. */
type Attempt = Deferred.Deferred<void, MailError>;

type LinkState =
  | { readonly type: "connecting"; readonly attempt: Attempt }
  | { readonly type: "connected"; readonly connection: MailConnection }
  /** Until the next try, also while the previous connection still closes. */
  | {
      readonly type: "waiting";
      readonly next: Attempt;
      /** Open once the user wants the next try now. */
      readonly wake: Latch.Latch;
      /** Whose share of the logins the next try uses. */
      login: LoginKind;
      /** Why there is no connection, or null when it ended without an error. */
      problem: MailError | null;
      /** When the server refused to sign in. */
      refusedAt: number | null;
    }
  | { readonly type: "stopped" };

type Waiting = Extract<LinkState, { type: "waiting" }>;

const createWaiting = (login: LoginKind): Waiting => ({
  type: "waiting",
  next: Deferred.makeUnsafe(),
  wake: Latch.makeUnsafe(),
  login,
  problem: null,
  refusedAt: null,
});

export type LiveMailbox = Effect.Success<ReturnType<typeof createLiveMailbox>>;

/** Each new connection starts with a sync, so nothing that happened in between is missed. */
export const createLiveMailbox = Effect.fnUntraced(function* (
  integrationId: number,
  firstLogin: LoginKind,
) {
  const { provider, credentials, onError } = yield* IntegrationSettings;
  const logins = yield* LoginLimit;
  const outOfLogins = createLoginLimitError(provider);
  const reading = createReadingState();
  const syncs = yield* Semaphore.make(1);
  /** Open while something changed that no job was made for. */
  const news = yield* Latch.make();

  let state: LinkState = createWaiting(firstLogin);
  /** In a row. Only a connection that lasts, or that got past a message, ends the row. */
  let failures = 0;
  let endsSinceSync = 0;
  let isQueued = false;
  let isThorough = true;

  const report = (error: unknown, source: string) =>
    Effect.sync(() => onError(error, { source, integrationId }));

  /** Mail goes on when the share of the user is used up. */
  const getLogin = ({ login }: Waiting, now: number) =>
    logins.getWait(login, now) > 0 ? "automatic" : login;

  /** The connection and the sync that uses it can both be the first to notice that it ended. */
  function startWaiting(): Waiting {
    if (state.type === "waiting") {
      return state;
    }
    const waiting = createWaiting("automatic");
    state = waiting;
    return waiting;
  }

  function stop() {
    const previous = state;
    state = { type: "stopped" };
    const error = toMailError(undefined, provider);
    switch (previous.type) {
      case "connecting":
        Deferred.doneUnsafe(previous.attempt, Effect.fail(error));
        break;
      case "waiting":
        Deferred.doneUnsafe(previous.next, Effect.fail(error));
        break;
      case "connected":
      case "stopped":
        break;
    }
  }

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

  const signIn = Effect.fnUntraced(function* (waiting: Waiting) {
    const found = yield* findMailbox(integrationId);
    if (!found) {
      return yield* Effect.fail(new NotConnected());
    }
    const { address, credentialId } = found.mailbox;
    const key = yield* readKey(credentialId);
    if (!(yield* logins.take(getLogin(waiting, yield* Clock.currentTimeMillis)))) {
      return yield* Effect.fail(outOfLogins);
    }
    return yield* connectMail({
      provider,
      address,
      key,
      onChange: () => {
        Latch.openUnsafe(news);
      },
      onError: (error, context) => onError(error, { ...context, integrationId }),
    });
  });

  const useConnection = Effect.fnUntraced(function* (connection: MailConnection) {
    const connectedAt = yield* Clock.currentTimeMillis;
    const passedBefore = reading.passed;
    isThorough = true;
    Latch.openUnsafe(news);
    yield* Effect.raceAllFirst([connection.ended, watch, queueSyncs]).pipe(
      Effect.onExit((exit) => {
        if (Exit.hasInterrupts(exit)) {
          stop();
        } else {
          const waiting = startWaiting();
          waiting.problem = (Exit.isSuccess(exit) ? exit.value : null) ?? waiting.problem;
        }
        // Closing ends the sync that uses it, which has to be over before the bytes are counted.
        const saveBytes = Effect.suspend(() =>
          saveReceivedBytes(integrationId, reading, connection.takeReceivedBytes()),
        );
        return Effect.andThen(connection.close, Semaphore.withPermit(syncs, saveBytes));
      }),
    );
    const lastedMs = (yield* Clock.currentTimeMillis) - connectedAt;
    if (reading.passed > passedBefore || lastedMs > TIMING.stableMs) {
      failures = 0;
    }
  });

  /** Not when Clanki itself has no logins left, because it can go on as soon as it has one. */
  const isRefused = (error: MailError) => error !== outOfLogins && isRefusal(error);

  /** Ends once there is no connection any more. */
  const connectOnce = Effect.gen(function* () {
    const waiting = startWaiting();
    state = { type: "connecting", attempt: waiting.next };
    const connection = yield* signIn(waiting);
    state = { type: "connected", connection };
    Deferred.doneUnsafe(waiting.next, Effect.void);
    yield* useConnection(connection);
  }).pipe(
    Effect.scoped,
    Effect.catchDefect((error) =>
      Effect.andThen(
        report(error, "mail_connection"),
        Effect.fail(toMailError(undefined, provider)),
      ),
    ),
    Effect.catchIf(isMailError, (error) =>
      Effect.map(Clock.currentTimeMillis, (now) => {
        const previous = state;
        const waiting = startWaiting();
        waiting.problem = error;
        if (previous.type === "connecting") {
          waiting.refusedAt = isRefused(error) ? now : null;
          Deferred.doneUnsafe(previous.attempt, Effect.fail(error));
        }
      }),
    ),
  );

  function getDelay(waiting: Waiting, now: number): number {
    const wait = logins.getWait(getLogin(waiting, now), now);
    if (waiting.problem && isRefused(waiting.problem)) {
      return Math.max(wait, TIMING.refusedRetryMs);
    }
    return wait > 0 ? wait : getBackoff(failures);
  }

  const saveProblem = (message: string, isBlocked: boolean) =>
    query(async (db) => {
      await db
        .update(integrations)
        .set({ lastSyncError: message, ...(isBlocked ? { status: "error" } : {}) })
        .where(eq(integrations.id, integrationId));
      announce([topics.integrations]);
    }).pipe(Effect.catchDefect((error) => report(error, "mail_connection")));

  const keep = Effect.gen(function* () {
    for (;;) {
      yield* connectOnce;
      const waiting = startWaiting();
      failures += 1;
      endsSinceSync += 1;
      const now = yield* Clock.currentTimeMillis;
      const isOutOfLogins = logins.getWait(getLogin(waiting, now), now) > 0;
      if (isOutOfLogins && !(waiting.problem && isRefusal(waiting.problem))) {
        waiting.problem = outOfLogins;
      }
      const { problem, wake } = waiting;
      // Servers and networks drop a connection now and then, which is no news to the user.
      if (problem && (!PASSING.has(problem.code) || endsSinceSync > 2)) {
        yield* saveProblem(problem.message, NEEDS_USER.has(problem.code));
      }
      yield* Effect.raceFirst(Effect.sleep(getDelay(waiting, now)), Latch.await(wake));
    }
  }).pipe(
    Effect.catchTag("NotConnected", () => Effect.void),
    Effect.ensuring(Effect.sync(stop)),
  );

  const syncNow = Effect.fnUntraced(function* (isRequested: boolean) {
    isQueued = false;
    const now = yield* Clock.currentTimeMillis;
    if (state.type !== "connected") {
      return yield* Effect.fail(new SyncInterrupted());
    }
    const { connection } = state;
    const wasThorough = isThorough;
    isThorough = false;
    yield* syncMailbox({
      integrationId,
      connection,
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
      Effect.catchCause((cause) => handleFailure(cause, connection, isRequested)),
    );
    endsSinceSync = 0;
  });

  /** The next connection waits until this sync is over, so it cannot be there yet. */
  const handleFailure = Effect.fnUntraced(function* <E>(
    cause: Cause.Cause<E>,
    connection: MailConnection,
    isRequested: boolean,
  ) {
    if (Cause.hasInterrupts(cause)) {
      return yield* Effect.failCause(cause);
    }
    if (state.type === "stopped") {
      return yield* Effect.fail(new SyncInterrupted());
    }
    const error = Cause.squash(cause);
    if (isMailError(error)) {
      const waiting = startWaiting();
      waiting.problem ??= error;
      waiting.login = isRequested ? "user" : waiting.login;
      yield* connection.close;
    } else {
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

    sync: (isRequested: boolean) =>
      Semaphore.withPermit(syncs, syncNow(isRequested)).pipe(
        // It may not have had its turn, and then no job would be made for later news.
        Effect.onInterrupt(() =>
          Effect.sync(() => {
            isQueued = false;
          }),
        ),
      ),

    waitUntilConnected: Effect.gen(function* () {
      const now = yield* Clock.currentTimeMillis;
      switch (state.type) {
        case "connected":
          return;
        case "connecting":
          return yield* Deferred.await(state.attempt);
        case "waiting": {
          const { problem, refusedAt, next, wake } = state;
          if (problem && refusedAt !== null && now - refusedAt < TIMING.cooldownMs) {
            return yield* Effect.fail(problem);
          }
          if (logins.getWait("user", now) > 0) {
            return yield* Effect.fail(outOfLogins);
          }
          state.login = "user";
          Latch.openUnsafe(wake);
          return yield* Deferred.await(next);
        }
        case "stopped":
          return yield* Effect.fail(toMailError(undefined, provider));
      }
    }),
  };
});
