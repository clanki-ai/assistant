import { eq } from "drizzle-orm";
import * as Effect from "effect/Effect";

import { getDb } from "@clanki/db";
import { integrations } from "@clanki/db/schema";
import type { Db, RunWithDb } from "@clanki/db/service";
import type { ReportError } from "@clanki/contracts/errors";
import { deleteRowByExternalKey, upsertRow } from "@clanki/ontology/rows";
import { RowSource } from "@clanki/ontology/write-context";
import { parseJsonRecord, parseUnknown } from "@clanki/contracts/parse";

import type { MailboxSnapshot, MailConnection } from "./connection.ts";
import { MailError } from "./errors.ts";
import {
  chooseTextParts,
  READER_VERSION,
  RefusedMessageError,
  sourceToEmailRow,
  toEmailRow,
  type EmailRow,
} from "./message.ts";
import type { MailProvider } from "@clanki/contracts/integrations/mail/provider";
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
  type PresentMessage,
  type TrackedMessage,
} from "./store.ts";
import { mailOptionsSchema } from "@clanki/contracts/integrations/mail/types";

/** Leaves room for the user's own mail program, which shares the limits of the service. */
const PAUSE_BETWEEN_MESSAGES_MS = 20;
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
  provider: MailProvider;
  connection: MailConnection;
  onError: ReportError;
  runEffect: RunWithDb;
  signal: AbortSignal;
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

const today = () => new Date().toISOString().slice(0, 10);

function countBytes(mailbox: MailboxState, { unsaved }: ReadingState) {
  const receivedOn = today();
  const isSameDay = mailbox.receivedOn === receivedOn;
  return {
    receivedOn,
    receivedBytes: (isSameDay ? mailbox.receivedBytes : 0) + unsaved.received,
    retriedBytes: (isSameDay ? mailbox.retriedBytes : 0) + unsaved.retried,
  };
}

/** Counts what a connection received after the last progress. No sync may run at the same time. */
export async function saveReceivedBytes(
  integrationId: number,
  reading: ReadingState,
  bytes: number,
): Promise<void> {
  reading.unsaved.received += bytes;
  const found = await findMailbox(integrationId);
  if (found && reading.unsaved.received > 0) {
    await saveProgress(integrationId, countBytes(found.mailbox, reading));
    reading.unsaved = { received: 0, retried: 0 };
  }
}

/**
 * Brings the rows up to date with the mailbox. It saves its progress after every message, so it can
 * stop anywhere, also by a crash, and the next one goes on. Doing it again changes nothing. Only
 * one may run per mailbox.
 */
export async function syncMailbox(options: SyncMailboxOptions): Promise<number | null> {
  const { integrationId, isRequested } = options;
  const found = await findMailbox(integrationId);
  if (!found) {
    return null;
  }

  const { mailbox, integration } = found;
  const run = createSyncRun(integrationId, getCursor(mailbox));
  const session = createSession(options, mailbox, integration, run);
  try {
    const runId = isRequested ? await run.getId() : null;
    await session.sync();
    await run.finish(run.stats.errors > 0 ? "partial" : "success", getCursor(mailbox));
    await getDb()
      .update(integrations)
      .set({ status: "connected", lastSyncAt: new Date(), lastSyncError: null })
      .where(eq(integrations.id, integrationId));
    return runId;
  } catch (error) {
    try {
      await session.saveBytes();
      await run.finish("failed", null);
    } catch (error_) {
      // Often for the same reason. The next run closes this one.
      options.onError(error_, { source: "mail_sync", integrationId });
    }
    throw error;
  }
}

function getCursor({ uidValidity, nextUid }: MailboxState): string | null {
  return uidValidity === null ? null : `${uidValidity}:${nextUid}`;
}

/**
 * The careful way refuses good messages with very many parts too. So after that the normal way gets
 * one try, and decides whether this version can never read it.
 */
const describeFailure = (error: unknown) => ({
  failedAt: error instanceof RefusedMessageError ? TRY_NORMALLY : new Date(),
  refusedBy: null,
});

function createSession(
  {
    integrationId,
    provider,
    connection,
    onError,
    runEffect,
    signal,
    reading,
    isThorough,
    retriesAll,
  }: SyncMailboxOptions,
  mailbox: MailboxState,
  integration: typeof integrations.$inferSelect,
  run: SyncRun,
) {
  const { userId, lastSyncAt } = integration;
  const { stats } = run;
  /** Which UIDs the server uses now. */
  let numbering = "";
  let isRetrying = false;

  /** Changes the state in memory and in the database. */
  async function save(changes: MailboxChanges, messages?: TrackedMessage[]) {
    const bytes = connection.takeReceivedBytes();
    reading.unsaved.received += bytes;
    reading.unsaved.retried += isRetrying ? bytes : 0;
    const allChanges = { ...changes, ...countBytes(mailbox, reading) };
    await saveProgress(integrationId, allChanges, messages);
    reading.unsaved = { received: 0, retried: 0 };
    Object.assign(mailbox, allChanges);
  }

  function checkLimit() {
    if (mailbox.receivedOn === today() && mailbox.receivedBytes >= provider.maxBytesPerDay) {
      throw new MailError({
        code: "mail_limit_reached",
        message: "Clanki has read a lot of mail today, and continues tomorrow by itself.",
      });
    }
  }

  async function writeRows<T, E>(write: Effect.Effect<T, E, Db>): Promise<T> {
    const source = {
      type: "integration",
      userId,
      integrationId,
      syncRunId: await run.getId(),
    } as const;
    return runEffect(write.pipe(Effect.provideService(RowSource, source)));
  }

  /**
   * Goes on without a message that cannot be read, and keeps track of it to try it again. Nothing is
   * left out for another reason, such as a database that is busy: then the sync stops here.
   */
  async function leaveOut(uid: number, error: unknown): Promise<PresentMessage[]> {
    const message = await connection.findMessage(uid);
    if (!message) {
      stats.skipped += 1;
      return [];
    }
    stats.errors += 1;
    reading.passed += 1;
    onError(new Error("A message could not be read", { cause: error }), {
      source: "mail_sync",
      integrationId,
      uid,
      detail: error instanceof MailError ? error.detail : undefined,
    });
    return [{ externalId: message.id, uid, ...describeFailure(error) }];
  }

  /** Downloads and decodes a message. Null when it is gone. */
  async function read(
    uid: number,
    isCareful = Date.now() < reading.carefulUntil,
  ): Promise<{ id: string; row: EmailRow } | null> {
    if (isCareful) {
      const message = await connection.readSource(uid);
      return message && { id: message.id, row: await sourceToEmailRow(message) };
    }

    const message = await connection.readMessage(uid);
    if (!message) {
      return null;
    }
    const parts = [];
    for (const chosen of chooseTextParts(message.structure)) {
      const content = await connection.readPart(uid, chosen.path);
      if (content) {
        parts.push({ chosen, content });
      }
    }
    return { id: message.id, row: await toEmailRow(message, parts) };
  }

  /** Saves what `read` returned, and returns what to keep track of. */
  async function saveRow(uid: number, message: Awaited<ReturnType<typeof read>>) {
    if (!message) {
      stats.skipped += 1;
      return [];
    }
    stats.fetched += 1;
    const { id: externalId, row } = message;
    const externalKey = { integrationId, externalKind: "message", externalId };
    const { created } = await writeRows(upsertRow("email", row, externalKey));
    stats[created ? "inserted" : "updated"] += 1;
    await new Promise((resolve) => {
      setTimeout(resolve, PAUSE_BETWEEN_MESSAGES_MS);
    });
    return [{ externalId, uid, failedAt: null, refusedBy: null }];
  }

  /** Returns what to keep track of, also when it could not be read. */
  async function importMessage(uid: number): Promise<TrackedMessage[]> {
    signal.throwIfAborted();
    checkLimit();
    const key = `${numbering}:${uid}`;
    const tried = reading.attempts.get(key) ?? 0;
    if (tried >= MAX_ATTEMPTS) {
      return leaveOut(uid, new Error("The connection ended each time it was read"));
    }
    reading.attempts.set(key, tried + 1);

    let message;
    try {
      message = await read(uid);
    } catch (error) {
      if (!(error instanceof MailError)) {
        return leaveOut(uid, error);
      }
      if (error.problem === "mail_message_unreadable") {
        // It ended the connection. The next one gets past this message, and past others like it.
        reading.carefulUntil = Date.now() + CAREFUL_MS;
        reading.passed += 1;
      }
      throw error;
    }
    reading.attempts.delete(key);
    return saveRow(uid, message);
  }

  /**
   * Tries the messages again that could not be read: all when the user asks, or once a day. Not those
   * that this version can never read.
   */
  async function retryFailed() {
    const now = Date.now();
    if (!retriesAll && now < reading.noRetriesUntil) {
      return;
    }
    // Before this, the bytes were not for a retry.
    await save({});
    isRetrying = true;
    for (const message of await listFailedMessages(integrationId)) {
      const { failedAt, refusedBy } = message;
      const isDue = retriesAll || !failedAt || now - failedAt.getTime() >= RETRY_FAILED_MS;
      if (!isDue || refusedBy === READER_VERSION) {
        continue;
      }
      signal.throwIfAborted();
      checkLimit();
      if (mailbox.receivedOn === today() && mailbox.retriedBytes >= MAX_RETRIED_BYTES) {
        break;
      }
      await retry(message);
    }
    await save({});
    isRetrying = false;
  }

  async function retry({ externalId, uid, failedAt }: PresentMessage) {
    const isLastTry = failedAt?.getTime() === TRY_NORMALLY.getTime();
    // Saved first, so that one that ends the connection comes last the next time.
    const failed = { externalId, uid, failedAt: new Date(), refusedBy: null };
    await save({}, [failed]);
    let message;
    try {
      message = await read(uid, !isLastTry);
    } catch (error) {
      if (error instanceof MailError) {
        reading.noRetriesUntil = Date.now() + RETRY_PAUSE_MS;
        if (isLastTry && error.problem === "mail_message_unreadable") {
          reading.passed += 1;
          await save({}, [{ ...failed, refusedBy: READER_VERSION }]);
        }
        throw error;
      }
      stats.errors += 1;
      const failure = isLastTry ? { refusedBy: READER_VERSION } : describeFailure(error);
      await save({}, [{ ...failed, ...failure }]);
      return;
    }
    if (message) {
      await save({}, await saveRow(uid, message));
    } else {
      await forgetMessages(integrationId, [externalId]);
    }
  }

  /** The newest messages. New mail that arrives meanwhile is for `catchUp`. */
  async function importFirst(snapshot: MailboxSnapshot) {
    if (!mailbox.isImporting) {
      const { uidValidity, uidNext, messageCount } = snapshot;
      const changes = { uidValidity, nextUid: uidNext, messageCount, isImporting: true };
      Object.assign(mailbox, changes);
      await replaceProgress(integrationId, changes, []);
    }

    const { maxMessages, query } = parseUnknown(
      mailOptionsSchema,
      parseJsonRecord(integration.config),
      "Unexpected settings of a mailbox",
    );
    const newest = await connection.listNewestUids(maxMessages, query);
    const tracked = await listTrackedMessages(integrationId);
    const done = new Set(tracked.map(({ uid }) => uid));
    for (const uid of newest) {
      if (uid < mailbox.nextUid && !done.has(uid)) {
        await save({}, await importMessage(uid));
      }
    }
    await save({ isImporting: false });
  }

  /**
   * Finds the imported messages again when their UIDs are unknown or no longer valid, and imports
   * what arrived since the last sync. Returns false when this mailbox has none of them.
   */
  async function relink(snapshot: MailboxSnapshot, since: Date): Promise<boolean> {
    const importedIds = await listImportedIds(integrationId);
    const before = [
      ...(await listTrackedMessages(integrationId)),
      ...(await listDiscardedMessages(integrationId)),
    ];
    const failed = new Map(
      before.flatMap((message) => (message.failedAt ? [[message.externalId, message]] : [])),
    );
    const linked: TrackedMessage[] = [];
    const recent: number[] = [];
    for await (const { uid, id, receivedAt } of connection.listAllMessages()) {
      if (uid >= snapshot.uidNext) {
        continue;
      }
      const { failedAt = null, refusedBy = null } = failed.get(id) ?? {};
      if (importedIds.has(id) || failedAt) {
        linked.push({ externalId: id, uid, failedAt, refusedBy });
      } else if (receivedAt.getTime() >= since.getTime() - CLOCK_MARGIN_MS) {
        recent.push(uid);
      }
    }
    await save({});
    if (linked.length === 0) {
      return false;
    }

    for (const uid of recent) {
      linked.push(...(await importMessage(uid)));
      await save({});
    }

    // After a new numbering, what was known before and is not there now has been removed.
    const seen = new Set(linked.map(({ externalId }) => externalId));
    const missing = before
      .filter(({ externalId }) => !seen.has(externalId))
      .map((message) => ({ ...message, uid: null }));

    const { uidValidity, uidNext, messageCount } = snapshot;
    const changes = { uidValidity, nextUid: uidNext, messageCount, isImporting: false };
    Object.assign(mailbox, changes);
    await replaceProgress(integrationId, changes, [...linked, ...missing]);
    return true;
  }

  async function catchUp({ uidNext, messageCount }: MailboxSnapshot): Promise<boolean> {
    const found = uidNext > mailbox.nextUid ? await connection.listUidsFrom(mailbox.nextUid) : [];
    const added = found.filter((uid) => uid < uidNext);
    const countBefore = messageCount - added.length;
    const hasRemovals = countBefore !== mailbox.messageCount;
    if (hasRemovals) {
      await markRemoved(messageCount);
      await save({ messageCount: countBefore });
    }

    for (const uid of added) {
      const imported = await importMessage(uid);
      await save({ nextUid: uid + 1, messageCount: mailbox.messageCount + 1 }, imported);
    }
    await save({ nextUid: uidNext });
    return hasRemovals;
  }

  /** Notes which imported messages are no longer among all mail. */
  async function markRemoved(messageCount: number) {
    const tracked = await listTrackedMessages(integrationId);
    if (tracked.length === 0) {
      return;
    }
    let lowest = Infinity;
    for (const { uid } of tracked) {
      lowest = Math.min(lowest, uid);
    }
    const present = new Set(await connection.listUidsFrom(lowest));
    let missing = tracked.filter(({ uid }) => !present.has(uid));

    // Gmail can be set to show only the newest messages. Older ones then disappear without being
    // deleted, so nothing can be said about them any more.
    if (missing.length > 0 && messageCount >= SMALLEST_FOLDER_LIMIT) {
      const oldest = (await connection.findOldestUid()) ?? 0;
      const hidden = missing.filter(({ uid }) => uid < oldest);
      await forgetMessages(
        integrationId,
        hidden.map(({ externalId }) => externalId),
      );
      missing = missing.filter(({ uid }) => uid >= oldest);
    }
    await save(
      {},
      missing.map((message) => ({ ...message, uid: null })),
    );
  }

  /** Deletes the rows of messages that are gone for good. Those in the bin and in spam stay. */
  async function deleteRemoved() {
    const candidates = await listDiscardedMessages(integrationId);
    const discarded = candidates.length > 0 ? await connection.listDiscardedIds() : null;
    if (!discarded) {
      return;
    }

    for (const message of candidates) {
      const { externalId } = message;
      if (discarded.has(externalId)) {
        continue;
      }
      signal.throwIfAborted();
      // It may have been moved back just now.
      const uid = await connection.findUid(externalId);
      if (uid !== null) {
        await save({}, [{ ...message, uid }]);
        continue;
      }
      const externalKey = { integrationId, externalKind: "message", externalId };
      const isDeleted = await writeRows(deleteRowByExternalKey("email", externalKey));
      stats[isDeleted ? "deleted" : "skipped"] += 1;
      await forgetMessages(integrationId, [externalId]);
    }
    await save({});
  }

  return {
    /** Counts what was received, also when the sync failed. */
    saveBytes: () => save({}),

    async sync() {
      checkLimit();
      let snapshot = await connection.openAllMail();
      numbering = snapshot.uidValidity;
      const isKnown = mailbox.uidValidity === snapshot.uidValidity;
      if (!isKnown || mailbox.isImporting) {
        const hasLinks = !isKnown && lastSyncAt !== null && (await relink(snapshot, lastSyncAt));
        if (!hasLinks) {
          if (!isKnown) {
            mailbox.isImporting = false;
          }
          await importFirst(snapshot);
        }
        snapshot = await connection.openAllMail();
      }
      const hasRemovals = await catchUp(snapshot);
      if (hasRemovals || isThorough) {
        await deleteRemoved();
      }
      // After new mail, which matters more.
      await retryFailed();
    },
  };
}
