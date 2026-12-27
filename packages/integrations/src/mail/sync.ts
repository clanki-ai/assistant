import { eq } from "drizzle-orm";
import * as Cause from "effect/Cause";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";

import { integrations } from "@clanki/db/schema";
import { query, type Db } from "@clanki/db/service";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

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
import { MailSettings } from "./settings.ts";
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
  type PresentMessage,
  type TrackedMessage,
} from "./store.ts";
import { mailOptionsSchema } from "@clanki/contracts/integrations/mail/types";

/** Leaves room for the user's own mail program, which shares the limits of the service. */
const PAUSE_BETWEEN_MESSAGES = "20 millis";
/** A message during which the connection ends this often is left out, or nothing after it would arrive. */
const MAX_ATTEMPTS = 3;
/** After a message that ended the connection, all are read in the way that no sender can break. */
const CAREFUL_MS = 60 * 60_000;
/** The network may have been at fault, or a new version can read it. */
const RETRY_FAILED_MS = 24 * 60 * 60_000;
/** After a retry that ended the connection, so that retries cost few logins. */
const RETRY_PAUSE_MS = 60 * 60_000;
/** Instead of when it failed: due at once, for a message that was only read in the careful way. */
const TRY_NORMALLY = new Date(0);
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
  /** Tries all messages again that could not be read, instead of once a day. */
  retriesAll: boolean;
};

/** What one connection learns about reading this mailbox for the next. */
export type ReadingState = {
  /** How often each message was tried. */
  attempts: Map<string, number>;
  carefulUntil: number;
  noRetriesUntil: number;
  /** How often the sync found a way past a message that held it up. */
  passed: number;
  /** Bytes that are not in the database yet. */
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

/** Counts what a connection received after the last progress. No sync may run at the same time. */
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

/** A message that was received, but that nothing could be made of. Never leaves the sync. */
class UndecodableMessage extends Error {
  readonly _tag = "UndecodableMessage";
}

/** All of a message was written by its sender, so any mistake can be about this one. */
const decode = <T>(run: () => T | Promise<T>) =>
  Effect.tryPromise({
    try: async () => run(),
    catch: (cause) => new UndecodableMessage("The message is not valid", { cause }),
  });

/** Saves which messages were handled, together with how far the sync got. */
type Track = (messages: TrackedMessage[]) => Effect.Effect<void, never, Db>;

/**
 * Brings the rows up to date with the mailbox. It saves its progress after every message, so it can
 * stop anywhere, also by a crash or an interruption, and the next one goes on. Doing it again changes
 * nothing. Only one may run per mailbox. Returns the run, which is only recorded when there was
 * something to do or when somebody asked for it.
 */
export const syncMailbox = Effect.fn("syncMailbox")(function* (options: SyncMailboxOptions) {
  const { integrationId, isRequested } = options;
  const { onError } = yield* MailSettings;
  const found = yield* findMailbox(integrationId);
  if (!found) {
    return yield* Effect.fail(new NotConnected());
  }

  const { mailbox, integration } = found;
  const run = yield* createSyncRun(integrationId, getCursor(mailbox));
  const session = yield* createSession(options, mailbox, integration, run);

  const saveSuccess = Effect.gen(function* () {
    yield* run.finish(run.stats.errors > 0 ? "partial" : "success", getCursor(mailbox));
    const lastSyncAt = new Date(yield* Clock.currentTimeMillis);
    yield* query((db) =>
      db
        .update(integrations)
        .set({ status: "connected", lastSyncAt, lastSyncError: null })
        .where(eq(integrations.id, integrationId)),
    );
  });
  const saveFailure = Effect.andThen(session.saveBytes, run.finish("failed", null)).pipe(
    Effect.catchCause((cause) =>
      // Often for the same reason. The next run closes this one.
      Effect.sync(() => onError(Cause.squash(cause), { source: "mail_sync", integrationId })),
    ),
  );

  const work = Effect.andThen(isRequested ? run.getId : Effect.void, session.sync);
  // An interruption while the success is saved comes too late to make it a failure.
  yield* Effect.uninterruptibleMask((restore) =>
    Effect.andThen(restore(work), saveSuccess).pipe(Effect.onError(() => saveFailure)),
  );
  return run;
});

function getCursor({ uidValidity, nextUid }: MailboxState): string | null {
  return uidValidity === null ? null : `${uidValidity}:${nextUid}`;
}

/**
 * The careful way refuses good messages with very many parts too. So after that the normal way gets
 * one try, and decides whether this version can never read it.
 */
const describeFailure = ({ cause }: UndecodableMessage, now: number) => ({
  failedAt: cause instanceof RefusedMessageError ? TRY_NORMALLY : new Date(now),
  refusedBy: null,
});

const createSession = Effect.fnUntraced(function* (
  { integrationId, connection, reading, isThorough, retriesAll }: SyncMailboxOptions,
  mailbox: MailboxState,
  integration: typeof integrations.$inferSelect,
  run: SyncRun,
) {
  const { provider, onError } = yield* MailSettings;
  const { userId, lastSyncAt } = integration;
  const { stats } = run;
  /** Which UIDs the server uses now. */
  let numbering = "";
  let isRetrying = false;

  /** Changes the state in memory and in the database, which an interruption must not separate. */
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

  /**
   * Goes on without a message that cannot be read, and keeps track of it to try it again. Nothing is
   * left out for another reason, such as a database that is busy: then the sync stops here.
   */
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
    const failure = describeFailure(error, yield* Clock.currentTimeMillis);
    return [{ externalId: message.id, uid, ...failure }];
  });

  /** Reads a message in the way that no sender can break. */
  const readCarefully = Effect.fnUntraced(function* (uid: number) {
    const message = yield* connection.readSource(uid);
    return message && { id: message.id, row: yield* decode(() => sourceToEmailRow(message)) };
  });

  /** Downloads and decodes a message. Null when it is gone. */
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

  /**
   * Writes the row of a message, and saves with `track` that it is there. An interruption must not
   * separate the two: the next sync would write the row again, which starts automations again.
   */
  const saveRow = Effect.fnUntraced(function* (
    uid: number,
    { id: externalId, row }: { id: string; row: EmailRow },
    track: Track,
  ) {
    stats.fetched += 1;
    yield* Effect.sleep(PAUSE_BETWEEN_MESSAGES);
    const externalKey = { integrationId, externalKind: "message", externalId };
    const write = Effect.gen(function* () {
      const { created } = yield* writeRows(upsertRow("email", row, externalKey));
      stats[created ? "inserted" : "updated"] += 1;
      yield* track([{ externalId, uid, failedAt: null, refusedBy: null }]);
    });
    yield* Effect.uninterruptible(write);
  });

  /** Imports a message, or leaves it out. `track` saves what to keep track of. */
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

  /**
   * Tries the messages again that could not be read: all when the user asks, or once a day. Not those
   * that this version can never read.
   */
  const retryFailed = Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis;
    if (!retriesAll && now < reading.noRetriesUntil) {
      return;
    }
    // Before this, the bytes were not for a retry.
    yield* save({});
    isRetrying = true;
    for (const message of yield* listFailedMessages(integrationId)) {
      const { failedAt, refusedBy } = message;
      const isDue = retriesAll || !failedAt || now - failedAt.getTime() >= RETRY_FAILED_MS;
      if (!isDue || refusedBy === READER_VERSION) {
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

  const retry = Effect.fnUntraced(function* ({ externalId, uid, failedAt }: PresentMessage) {
    const isLastTry = failedAt?.getTime() === TRY_NORMALLY.getTime();
    // Saved first, so that one that ends the connection comes last the next time.
    const now = yield* Clock.currentTimeMillis;
    const failed = { externalId, uid, failedAt: new Date(now), refusedBy: null };
    const refused = { ...failed, refusedBy: READER_VERSION };
    yield* save({}, [failed]);

    yield* read(uid, !isLastTry).pipe(
      Effect.tapErrorTag("MailMessageUnreadable", () =>
        isLastTry
          ? Effect.suspend(() => {
              reading.passed += 1;
              return save({}, [refused]);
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
        return save({}, [isLastTry ? refused : { ...failed, ...describeFailure(error, now) }]);
      }),
    );
  });

  /** The newest messages. New mail that arrives meanwhile is for `catchUp`. */
  const importFirst = Effect.fnUntraced(function* (snapshot: MailboxSnapshot) {
    if (!mailbox.isImporting) {
      const { uidValidity, uidNext, messageCount } = snapshot;
      const changes = { uidValidity, nextUid: uidNext, messageCount, isImporting: true };
      Object.assign(mailbox, changes);
      yield* replaceProgress(integrationId, changes, []);
    }

    const { maxMessages, query: filter } = parseUnknown(
      mailOptionsSchema,
      parseJsonRecord(integration.config),
      "Unexpected settings of a mailbox",
    );
    const newest = yield* connection.listNewestUids(maxMessages, filter);
    const tracked = yield* listTrackedMessages(integrationId);
    const done = new Set(tracked.map(({ uid }) => uid));
    for (const uid of newest) {
      if (uid < mailbox.nextUid && !done.has(uid)) {
        yield* importMessage(uid, (messages) => save({}, messages));
      }
    }
    yield* save({ isImporting: false });
  });

  /**
   * Finds the imported messages again when their UIDs are unknown or no longer valid, and imports
   * what arrived since the last sync. Returns false when this mailbox has none of them.
   */
  const relink = Effect.fnUntraced(function* (snapshot: MailboxSnapshot, since: Date) {
    const importedIds = yield* listImportedIds(integrationId);
    const before = [
      ...(yield* listTrackedMessages(integrationId)),
      ...(yield* listDiscardedMessages(integrationId)),
    ];
    const failed = new Map(
      before.flatMap((message) => (message.failedAt ? [[message.externalId, message]] : [])),
    );
    const linked: TrackedMessage[] = [];
    const recent: number[] = [];
    yield* connection.visitAllMessages(({ uid, id, receivedAt }) => {
      if (uid >= snapshot.uidNext) {
        return;
      }
      const { failedAt = null, refusedBy = null } = failed.get(id) ?? {};
      if (importedIds.has(id) || failedAt) {
        linked.push({ externalId: id, uid, failedAt, refusedBy });
      } else if (receivedAt.getTime() >= since.getTime() - CLOCK_MARGIN_MS) {
        recent.push(uid);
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

  /** Notes which imported messages are no longer among all mail. */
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

    // Gmail can be set to show only the newest messages. Older ones then disappear without being
    // deleted, so nothing can be said about them any more.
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

  /** Deletes the rows of messages that are gone for good. Those in the bin and in spam stay. */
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
        const isDeleted = yield* writeRows(deleteRowByExternalKey("email", externalKey));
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
    /** Counts what was received, also when the sync failed. */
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
