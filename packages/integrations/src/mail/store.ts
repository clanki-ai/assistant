import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";

import type { Database } from "@clanki/db";
import {
  imapMailboxes,
  imapMessages,
  integrationExternalIds,
  integrations,
} from "@clanki/db/schema";
import { query } from "@clanki/db/service";

export type MailboxState = typeof imapMailboxes.$inferSelect;
export type MailboxChanges = Partial<Omit<MailboxState, "integrationId">>;
export type TrackedMessage = {
  externalId: string;
  /** Null for a message in the bin or in spam. */
  uid: number | null;
  /** When it last could not be read. Null for a message that was imported. */
  failedAt: Date | null;
  /** The version of the reader that can never read it. */
  refusedBy: number | null;
};
export type PresentMessage = TrackedMessage & { uid: number };

/** Rows per statement. SQLite limits how many values one may have. */
const CHUNK_SIZE = 500;

const chunk = <T>(items: T[]): T[][] =>
  Array.from({ length: Math.ceil(items.length / CHUNK_SIZE) }, (_, index) =>
    items.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
  );

export const findMailbox = Effect.fnUntraced(function* (integrationId: number) {
  const rows = yield* query((db) =>
    db
      .select({ mailbox: imapMailboxes, integration: integrations })
      .from(imapMailboxes)
      .innerJoin(integrations, eq(integrations.id, imapMailboxes.integrationId))
      .where(eq(imapMailboxes.integrationId, integrationId)),
  );
  return rows.at(0) ?? null;
});

export const listMailboxIds = Effect.fnUntraced(function* () {
  const rows = yield* query((db) =>
    db.select({ id: imapMailboxes.integrationId }).from(imapMailboxes),
  );
  return rows.map(({ id }) => id);
});

const updateMailbox = (db: Database, integrationId: number, changes: MailboxChanges) =>
  db.update(imapMailboxes).set(changes).where(eq(imapMailboxes.integrationId, integrationId));

const insertMessages = (db: Database, integrationId: number, messages: TrackedMessage[]) =>
  chunk(messages).map((part) =>
    db
      .insert(imapMessages)
      .values(part.map((message) => ({ ...message, integrationId })))
      .onConflictDoUpdate({
        target: [imapMessages.integrationId, imapMessages.externalId],
        set: {
          uid: sql`excluded.uid`,
          failedAt: sql`excluded.failed_at`,
          refusedBy: sql`excluded.refused_by`,
        },
      }),
  );

/** Saves how far the sync got, together with the messages it handled. */
export const saveProgress = (
  integrationId: number,
  changes: MailboxChanges,
  messages: TrackedMessage[] = [],
) =>
  query((db) =>
    db.batch([
      updateMailbox(db, integrationId, changes),
      ...insertMessages(db, integrationId, messages),
    ]),
  );

/** Starts over with another numbering of the messages. */
export const replaceProgress = (
  integrationId: number,
  changes: MailboxChanges,
  messages: TrackedMessage[],
) =>
  query((db) => {
    const statements: Array<BatchItem<"sqlite">> = insertMessages(db, integrationId, messages);
    return db.batch([
      db.delete(imapMessages).where(eq(imapMessages.integrationId, integrationId)),
      updateMailbox(db, integrationId, changes),
      ...statements,
    ]);
  });

/** The IDs of all mail that was ever imported, also over another connection. */
export const listImportedIds = Effect.fnUntraced(function* (integrationId: number) {
  const rows = yield* query((db) =>
    db
      .select({ id: integrationExternalIds.externalId })
      .from(integrationExternalIds)
      .where(
        and(
          eq(integrationExternalIds.integrationId, integrationId),
          eq(integrationExternalIds.externalKind, "message"),
        ),
      ),
  );
  return new Set(rows.map(({ id }) => id));
});

const findMessages = (integrationId: number, ...conditions: SQL[]) => {
  const { externalId, uid, failedAt, refusedBy } = imapMessages;
  return query((db) =>
    db
      .select({ externalId, uid, failedAt, refusedBy })
      .from(imapMessages)
      .where(and(eq(imapMessages.integrationId, integrationId), ...conditions))
      .orderBy(asc(failedAt)),
  );
};

const isPresent = (message: TrackedMessage): message is PresentMessage => message.uid !== null;

const onlyPresent = Effect.map((messages: TrackedMessage[]) =>
  messages.filter((message) => isPresent(message)),
);

export const listTrackedMessages = (integrationId: number) =>
  onlyPresent(findMessages(integrationId));

/** Those that could not be read, the one that waited longest first. */
export const listFailedMessages = (integrationId: number) =>
  onlyPresent(findMessages(integrationId, isNotNull(imapMessages.failedAt)));

/** Messages that are no longer among all mail, but were still in the bin or in spam. */
export const listDiscardedMessages = (integrationId: number) =>
  findMessages(integrationId, isNull(imapMessages.uid));

export const forgetMessages = Effect.fnUntraced(function* (
  integrationId: number,
  externalIds: string[],
) {
  for (const part of chunk(externalIds)) {
    yield* query((db) =>
      db
        .delete(imapMessages)
        .where(
          and(
            eq(imapMessages.integrationId, integrationId),
            inArray(imapMessages.externalId, part),
          ),
        ),
    );
  }
});
