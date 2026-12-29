import { eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { topics } from "@clanki/contracts/topics";
import { integrations } from "@clanki/db/schema";
import { announce } from "@clanki/db/changes";
import { query, type Db } from "@clanki/db/service";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";

import { gmailContract } from "../contracts/gmail.ts";
import { ensureIntegrationTable } from "../schema.ts";
import { IntegrationSettings } from "../settings.ts";
import type { MailboxSnapshot, MailConnection } from "./connection.ts";
import { createMailError, isMailError, NotConnected } from "./errors.ts";
import {
  chooseTextParts,
  READER_VERSION,
  RefusedMessageError,
  sourceToEmailRow,
  toEmailRow,
  type EmailRow,
} from "./message.ts";
import { createSyncRun, type SyncRun } from "./runs.ts";
import {
  findMailbox,
  forgetMessages,
  listDiscardedMessages,
  listFailedMessages,
  listImportedIds,
  listTrackedMessages,
  replaceProgress,
  saveProgress,
  type MailboxChanges,
  type MailboxState,
  type MessageState,
  type PresentMessage,
  type TrackedMessage,
} from "./store.ts";

const FIRST_IMPORT_MESSAGES = 50;
/** Leaves room for the user's own mail program, which shares the limits of the service. */
const PAUSE_BETWEEN_MESSAGES = "20 millis";
/** After this many ended connections a message is left out, or nothing after it would arrive. */
const MAX_ATTEMPTS = 3;
/** After a message that ended the connection, all are read in the way that no sender can break. */
const CAREFUL_MS = 60 * 60_000;
const RETRY_FAILED_MS = 24 * 60 * 60_000;
/** After a retry that ended the connection, so that retries cost few logins. */
const RETRY_PAUSE_MS = 60 * 60_000;
/** Per day, also when the user asks. The rest of the daily limit is for new mail. */
const MAX_RETRIED_BYTES = 50 * 1024 * 1024;
/** Mail counts as new since the last sync from a bit earlier, because clocks differ. */
const CLOCK_MARGIN_MS = 60 * 60_000;
/** The smallest number of messages per folder that Gmail can be set to show. */
const SMALLEST_FOLDER_LIMIT = 1_000;

export type SyncMailboxOptions = {
  integrationId: number;
  connection: MailConnection;
  reading: ReadingState;
  /** Also looks whether mail in the bin and in spam still exists. */
  isThorough: boolean;
  /** Records the sync even when there is nothing new. */
  isRequested: boolean;
  retriesAll: boolean;
};

export type ReadingState = {
  attempts: Map<string, number>;
  carefulUntil: number;
  noRetriesUntil: number;
  /** How often the sync found a way past a message that held it up. */
  passed: number;
  unsaved: { received: number; retried: number };
};

export const createReadingState = (): ReadingState => ({
  attempts: new Map(),
  carefulUntil: 0,
  noRetriesUntil: 0,
  passed: 0,
  unsaved: { received: 0, retried: 0 },
});

const getDay = (now: number) => new Date(now).toISOString().slice(0, 10);

function countBytes(mailbox: MailboxState, { unsaved }: ReadingState, now: number) {
  const receivedOn = getDay(now);
  const isSameDay = mailbox.receivedOn === receivedOn;
  return {
    receivedOn,
    receivedBytes: (isSameDay ? mailbox.receivedBytes : 0) + unsaved.received,
    retriedBytes: (isSameDay ? mailbox.retriedBytes : 0) + unsaved.retried,
  };
}

/** No sync may run at the same time. */
export const saveReceivedBytes = Effect.fnUntraced(function* (
  integrationId: number,
  reading: ReadingState,
  bytes: number,
) {
  reading.unsaved.received += bytes;
  const now = yield* Clock.currentTimeMillis;
  const found = yield* findMailbox(integrationId);
  if (found && reading.unsaved.received > 0) {
    yield* saveProgress(integrationId, countBytes(found.mailbox, reading, now));
    reading.unsaved = { received: 0, retried: 0 };
  }
});

class UndecodableMessage extends Error {
  readonly _tag = "UndecodableMessage";
}

/** All of a message was written by its sender, so any mistake can be about this one. */
const decode = <T>(run: () => T | Promise<T>) =>
  Effect.tryPromise({
    try: async () => run(),
    catch: (cause) => new UndecodableMessage("The message is not valid", { cause }),
  });

type Track = (messages: TrackedMessage[]) => Effect.Effect<void, never, Db>;

/** May stop anywhere, also by a crash, and the next one goes on. Only one may run per mailbox. */
export const syncMailbox = Effect.fn("syncMailbox")(function* (options: SyncMailboxOptions) {
  const { integrationId, isRequested } = options;
  const { onError } = yield* IntegrationSettings;
  const found = yield* findMailbox(integrationId);
  if (!found) {
    return yield* Effect.fail(new NotConnected());
  }

  const { mailbox, integration } = found;
  const run = yield* createSyncRun(integrationId);
  const session = yield* createSession(options, mailbox, integration, run);

  const saveSuccess = Effect.gen(function* () {
    yield* run.finish(run.stats.errors > 0 ? "partial" : "success");
    const lastSyncAt = new Date(yield* Clock.currentTimeMillis);
    yield* query((db) =>
      db
        .update(integrations)
        .set({ status: "connected", lastSyncAt, lastSyncError: null })
        .where(eq(integrations.id, integrationId)),
    );
  });
  const saveFailure = Effect.andThen(session.saveBytes, run.finish("failed")).pipe(
    Effect.catchCause((cause) =>
      // Often for the same reason. The next run closes this one.
      Effect.sync(() => onError(Cause.squash(cause), { source: "mail_sync", integrationId })),
    ),
  );

  const work = Effect.andThen(isRequested ? run.getId : Effect.void, session.sync);
  // An interruption while the success is saved comes too late to make it a failure.
  yield* Effect.uninterruptibleMask((restore) =>
    Effect.andThen(restore(work), saveSuccess).pipe(
      Effect.onError(() => saveFailure),
      // Once for all messages. A sync that failed can have left some out too.
      Effect.ensuring(Effect.sync(() => announce([topics.integrations]))),
    ),
  );
});

const describeFailure = ({ cause }: UndecodableMessage, now: number): MessageState =>
  cause instanceof RefusedMessageError
    ? { type: "lastTry" }
    : { type: "failed", at: new Date(now) };

function canRetry(state: MessageState, now: number, retriesAll: boolean): boolean {
  const isDue = (at: Date) => retriesAll || now - at.getTime() >= RETRY_FAILED_MS;
  switch (state.type) {
    case "imported":
      return false;
    case "lastTry":
      return true;
    case "failed":
      return isDue(state.at);
    case "refused":
      return state.by !== READER_VERSION && isDue(state.at);
  }
}

const createSession = Effect.fnUntraced(function* (
  { integrationId, connection, reading, isThorough, retriesAll }: SyncMailboxOptions,
  mailbox: MailboxState,
  integration: typeof integrations.$inferSelect,
  run: SyncRun,
) {
  const { provider, onError } = yield* IntegrationSettings;
  const { userId, lastSyncAt } = integration;
  const { stats } = run;
  const table = yield* ensureIntegrationTable(gmailContract);
  let numbering = "";
  let isRetrying = false;

  /** An interruption must not separate the state in memory from the database. */
  const save = Effect.fnUntraced(function* (changes: MailboxChanges, messages?: TrackedMessage[]) {
    const bytes = connection.takeReceivedBytes();
    reading.unsaved.received += bytes;
    reading.unsaved.retried += isRetrying ? bytes : 0;
    const now = yield* Clock.currentTimeMillis;
    const allChanges = { ...changes, ...countBytes(mailbox, reading, now) };
    yield* saveProgress(integrationId, allChanges, messages);
    reading.unsaved = { received: 0, retried: 0 };
    Object.assign(mailbox, allChanges);
  }, Effect.uninterruptible);

  const checkLimit = Effect.gen(function* () {
    const today = getDay(yield* Clock.currentTimeMillis);
    if (mailbox.receivedOn === today && mailbox.receivedBytes >= provider.maxBytesPerDay) {
      return yield* Effect.fail(
        createMailError({
          code: "mail_limit_reached",
          message: "Clanki has read a lot of mail today, and continues tomorrow by itself.",
        }),
      );
    }
  });

  const writeRows = Effect.fnUntraced(function* <T, E>(write: Effect.Effect<T, E, Db>) {
    const source = {
      type: "integration",
      userId,
      integrationId,
      syncRunId: yield* run.getId,
    } as const;
    return yield* Effect.provideService(write, RowSource, source);
  });

  /** Only for a message that cannot be read. After any other error, the sync has to stop. */
  const leaveOut = Effect.fnUntraced(function* (uid: number, error: UndecodableMessage) {
    const message = yield* connection.findMessage(uid);
    if (!message) {
      stats.skipped += 1;
      return [];
    }
    stats.errors += 1;
    reading.passed += 1;
    onError(new Error("A message could not be read", { cause: error.cause }), {
      source: "mail_sync",
      integrationId,
      uid,
    });
    const state = describeFailure(error, yield* Clock.currentTimeMillis);
    return [{ externalId: message.id, uid, state }];
  });

  /** No sender can break this way. */
  const readCarefully = Effect.fnUntraced(function* (uid: number) {
    const message = yield* connection.readSource(uid);
    return message && { id: message.id, row: yield* decode(() => sourceToEmailRow(message)) };
  });

  const read = Effect.fnUntraced(function* (uid: number, isCareful: boolean) {
    if (isCareful) {
      return yield* readCarefully(uid);
    }

    const message = yield* connection.readMessage(uid);
    if (!message) {
      return null;
    }
    const { structure } = message;
    if (!structure) {
      return yield* readCarefully(uid);
    }
    const parts: Parameters<typeof toEmailRow>[1] = [];
    for (const chosen of yield* decode(() => chooseTextParts(structure))) {
      const content = yield* connection.readPart(uid, chosen.path);
      if (content) {
        parts.push({ chosen, content });
      }
    }
    return { id: message.id, row: yield* decode(() => toEmailRow(message, parts)) };
  });

  /** An interruption between the two would write the row again, which starts automations again. */
  const saveRow = Effect.fnUntraced(function* (
    uid: number,
    { id: externalId, row }: { id: string; row: EmailRow },
    track: Track,
  ) {
    stats.fetched += 1;
    yield* Effect.sleep(PAUSE_BETWEEN_MESSAGES);
    const externalKey = { integrationId, externalKind: "message", externalId };
    const write = Effect.gen(function* () {
      const { created } = yield* writeRows(upsertRow(table, row, externalKey));
      stats[created ? "inserted" : "updated"] += 1;
      yield* track([{ externalId, uid, state: { type: "imported" } }]);
    });
    yield* Effect.uninterruptible(write);
  });

  const importMessage = Effect.fnUntraced(function* (uid: number, track: Track) {
    yield* checkLimit;
    const key = `${numbering}:${uid}`;
    const tried = reading.attempts.get(key) ?? 0;
    if (tried >= MAX_ATTEMPTS) {
      const cause = new Error("The connection ended each time it was read");
      const givenUp = new UndecodableMessage("The message was given up", { cause });
      return yield* track(yield* leaveOut(uid, givenUp));
    }
    reading.attempts.set(key, tried + 1);

    const now = yield* Clock.currentTimeMillis;
    yield* read(uid, now < reading.carefulUntil).pipe(
      Effect.tapErrorTag("MailMessageUnreadable", () =>
        Effect.sync(() => {
          // It ended the connection. The next one gets past this message, and past others like it.
          reading.carefulUntil = now + CAREFUL_MS;
          reading.passed += 1;
        }),
      ),
      // That was not because of the message.
      Effect.onInterrupt(() => Effect.sync(() => reading.attempts.set(key, tried))),
      Effect.flatMap((message) => {
        reading.attempts.delete(key);
        if (!message) {
          stats.skipped += 1;
          return track([]);
        }
        return saveRow(uid, message, track);
      }),
      Effect.catchTag("UndecodableMessage", (error) => Effect.flatMap(leaveOut(uid, error), track)),
    );
  });

  const retryFailed = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    if (!retriesAll && now < reading.noRetriesUntil) {
      return;
    }
    // Before this, the bytes were not for a retry.
    yield* save({});
    isRetrying = true;
    for (const message of yield* listFailedMessages(integrationId)) {
      if (!canRetry(message.state, now, retriesAll)) {
        continue;
      }
      yield* checkLimit;
      const today = getDay(yield* Clock.currentTimeMillis);
      if (mailbox.receivedOn === today && mailbox.retriedBytes >= MAX_RETRIED_BYTES) {
        break;
      }
      yield* retry(message);
    }
    yield* save({});
    isRetrying = false;
  });

  const retry = Effect.fnUntraced(function* ({ externalId, uid, state }: PresentMessage) {
    const isLastTry = state.type === "lastTry";
    const now = yield* Clock.currentTimeMillis;
    const at = new Date(now);
    const saveState = (next: MessageState) => save({}, [{ externalId, uid, state: next }]);
    const refused: MessageState = { type: "refused", at, by: READER_VERSION };
    // Saved first, so that one that ends the connection comes last the next time. A last try that is
    // cut off by something else is lost, and comes again after the careful way refused it again.
    yield* saveState({ type: "failed", at });

    yield* read(uid, !isLastTry).pipe(
      Effect.tapErrorTag("MailMessageUnreadable", () =>
        isLastTry
          ? Effect.suspend(() => {
              reading.passed += 1;
              return saveState(refused);
            })
          : Effect.void,
      ),
      Effect.tapError((error) =>
        Effect.sync(() => {
          if (isMailError(error)) {
            reading.noRetriesUntil = now + RETRY_PAUSE_MS;
          }
        }),
      ),
      Effect.flatMap((message) =>
        message
          ? saveRow(uid, message, (imported) => save({}, imported))
          : forgetMessages(integrationId, [externalId]),
      ),
      Effect.catchTag("UndecodableMessage", (error) => {
        stats.errors += 1;
        return saveState(isLastTry ? refused : describeFailure(error, now));
      }),
    );
  });

  /** New mail that arrives meanwhile is for `catchUp`. */
  const importFirst = Effect.fnUntraced(function* (snapshot: MailboxSnapshot) {
    if (!mailbox.isImporting) {
      const { uidValidity, uidNext, messageCount } = snapshot;
      const changes = { uidValidity, nextUid: uidNext, messageCount, isImporting: true };
      Object.assign(mailbox, changes);
      yield* replaceProgress(integrationId, changes, []);
    }

    const newest = yield* connection.listNewestUids(FIRST_IMPORT_MESSAGES);
    const tracked = yield* listTrackedMessages(integrationId);
    const done = new Set(tracked.map(({ uid }) => uid));
    for (const uid of newest) {
      if (uid < mailbox.nextUid && !done.has(uid)) {
        yield* importMessage(uid, (messages) => save({}, messages));
      }
    }
    yield* save({ isImporting: false });
  });

  /** For when the UIDs are unknown or no longer valid. False when this mailbox has no imported mail. */
  const relink = Effect.fnUntraced(function* (snapshot: MailboxSnapshot, since: Date) {
    const importedIds = yield* listImportedIds(integrationId);
    const before = [
      ...(yield* listTrackedMessages(integrationId)),
      ...(yield* listDiscardedMessages(integrationId)),
    ];
    const failed = new Map(
      before.flatMap(({ externalId, state }) =>
        state.type === "imported" ? [] : [[externalId, state]],
      ),
    );
    const isReconnected = mailbox.uidValidity === null;
    const linked: TrackedMessage[] = [];
    const recent: number[] = [];
    yield* connection.visitAllMessages(({ uid, id, receivedAt }) => {
      if (uid >= snapshot.uidNext) {
        return;
      }
      const state = failed.get(id) ?? (importedIds.has(id) ? { type: "imported" } : null);
      if (state) {
        linked.push({ externalId: id, uid, state });
      } else if (receivedAt.getTime() >= since.getTime() - CLOCK_MARGIN_MS) {
        recent.push(uid);
      } else if (isReconnected && linked.length > 0) {
        // The server lists the oldest first, and all after the oldest imported one were tried. So this
        // one could not be read, which disconnecting forgot. The old date makes it due for a retry.
        linked.push({ externalId: id, uid, state: { type: "failed", at: new Date(0) } });
      }
    });
    yield* save({});
    if (linked.length === 0) {
      return false;
    }

    // Until all are linked, the next sync starts over, and finds these by their rows.
    const link: Track = (messages) => {
      linked.push(...messages);
      return save({});
    };
    for (const uid of recent) {
      yield* importMessage(uid, link);
    }

    // After a new numbering, what was known before and is not there now has been removed.
    const seen = new Set(linked.map(({ externalId }) => externalId));
    const missing = before
      .filter(({ externalId }) => !seen.has(externalId))
      .map((message) => ({ ...message, uid: null }));

    const { uidValidity, uidNext, messageCount } = snapshot;
    const changes = { uidValidity, nextUid: uidNext, messageCount, isImporting: false };
    Object.assign(mailbox, changes);
    yield* replaceProgress(integrationId, changes, [...linked, ...missing]);
    return true;
  });

  const catchUp = Effect.fnUntraced(function* ({ uidNext, messageCount }: MailboxSnapshot) {
    const found = uidNext > mailbox.nextUid ? yield* connection.listUidsFrom(mailbox.nextUid) : [];
    const added = found.filter((uid) => uid < uidNext);
    const countBefore = messageCount - added.length;
    const hasRemovals = countBefore !== mailbox.messageCount;
    if (hasRemovals) {
      yield* markRemoved(messageCount);
      yield* save({ messageCount: countBefore });
    }

    for (const uid of added) {
      yield* importMessage(uid, (messages) =>
        save({ nextUid: uid + 1, messageCount: mailbox.messageCount + 1 }, messages),
      );
    }
    yield* save({ nextUid: uidNext });
    return hasRemovals;
  });

  const markRemoved = Effect.fnUntraced(function* (messageCount: number) {
    const tracked = yield* listTrackedMessages(integrationId);
    if (tracked.length === 0) {
      return;
    }
    let lowest = Infinity;
    for (const { uid } of tracked) {
      lowest = Math.min(lowest, uid);
    }
    const present = new Set(yield* connection.listUidsFrom(lowest));
    let missing = tracked.filter(({ uid }) => !present.has(uid));

    // Gmail can be set to show only the newest messages. Older ones then disappear, but still exist.
    if (missing.length > 0 && messageCount >= SMALLEST_FOLDER_LIMIT) {
      const oldest = (yield* connection.findOldestUid) ?? 0;
      const hidden = missing.filter(({ uid }) => uid < oldest);
      yield* forgetMessages(
        integrationId,
        hidden.map(({ externalId }) => externalId),
      );
      missing = missing.filter(({ uid }) => uid >= oldest);
    }
    yield* save(
      {},
      missing.map((message) => ({ ...message, uid: null })),
    );
  });

  /** Mail in the bin and in spam keeps its row. */
  const deleteRemoved = Effect.gen(function* () {
    const candidates = yield* listDiscardedMessages(integrationId);
    const discarded = candidates.length > 0 ? yield* connection.listDiscardedIds : null;
    if (!discarded) {
      return;
    }

    for (const message of candidates) {
      const { externalId } = message;
      if (discarded.has(externalId)) {
        continue;
      }
      // It may have been moved back just now.
      const uid = yield* connection.findUid(externalId);
      if (uid !== null) {
        yield* save({}, [{ ...message, uid }]);
        continue;
      }
      const externalKey = { integrationId, externalKind: "message", externalId };
      const remove = Effect.gen(function* () {
        const isDeleted = yield* writeRows(deleteRowByExternalKey(table, externalKey));
        stats[isDeleted ? "deleted" : "skipped"] += 1;
        yield* forgetMessages(integrationId, [externalId]);
      }).pipe(
        // It stays for as long as another row links to it.
        Effect.catchTag("RowReferenced", () =>
          Effect.sync(() => {
            stats.skipped += 1;
          }),
        ),
      );
      yield* Effect.uninterruptible(remove);
    }
    yield* save({});
  });

  return {
    saveBytes: save({}),

    sync: Effect.gen(function* () {
      yield* checkLimit;
      let snapshot = yield* connection.openAllMail;
      numbering = snapshot.uidValidity;
      const isKnown = mailbox.uidValidity === snapshot.uidValidity;
      if (!isKnown || mailbox.isImporting) {
        const hasLinks = !isKnown && lastSyncAt !== null && (yield* relink(snapshot, lastSyncAt));
        if (!hasLinks) {
          if (!isKnown) {
            mailbox.isImporting = false;
          }
          yield* importFirst(snapshot);
        }
        snapshot = yield* connection.openAllMail;
      }
      const hasRemovals = yield* catchUp(snapshot);
      if (hasRemovals || isThorough) {
        yield* deleteRemoved;
      }
      // After new mail, which matters more.
      yield* retryFailed;
    }),
  };
});
