import { and, asc, eq, inArray, isNotNull, isNull, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";

import { getDb } from "@clanki/db";
import {
  imapMailboxes,
  imapMessages,
  integrationExternalIds,
  integrations,
} from "@clanki/db/schema";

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

export async function findMailbox(integrationId: number) {
  const rows = await getDb()
    .select({ mailbox: imapMailboxes, integration: integrations })
    .from(imapMailboxes)
    .innerJoin(integrations, eq(integrations.id, imapMailboxes.integrationId))
    .where(eq(imapMailboxes.integrationId, integrationId));
  return rows.at(0) ?? null;
}

export async function listMailboxIds(): Promise<number[]> {
  const rows = await getDb().select({ id: imapMailboxes.integrationId }).from(imapMailboxes);
  return rows.map(({ id }) => id);
}

const updateMailbox = (integrationId: number, changes: MailboxChanges) =>
  getDb().update(imapMailboxes).set(changes).where(eq(imapMailboxes.integrationId, integrationId));

const insertMessages = (integrationId: number, messages: TrackedMessage[]) =>
  chunk(messages).map((part) =>
    getDb()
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
export async function saveProgress(
  integrationId: number,
  changes: MailboxChanges,
  messages: TrackedMessage[] = [],
): Promise<void> {
  await getDb().batch([
    updateMailbox(integrationId, changes),
    ...insertMessages(integrationId, messages),
  ]);
}

/** Starts over with another numbering of the messages. */
export async function replaceProgress(
  integrationId: number,
  changes: MailboxChanges,
  messages: TrackedMessage[],
): Promise<void> {
  const statements: Array<BatchItem<"sqlite">> = insertMessages(integrationId, messages);
  await getDb().batch([
    getDb().delete(imapMessages).where(eq(imapMessages.integrationId, integrationId)),
    updateMailbox(integrationId, changes),
    ...statements,
  ]);
}

/** The IDs of all mail that was ever imported, also over another connection. */
export async function listImportedIds(integrationId: number): Promise<Set<string>> {
  const rows = await getDb()
    .select({ id: integrationExternalIds.externalId })
    .from(integrationExternalIds)
    .where(
      and(
        eq(integrationExternalIds.integrationId, integrationId),
        eq(integrationExternalIds.externalKind, "message"),
      ),
    );
  return new Set(rows.map(({ id }) => id));
}

function findMessages(integrationId: number, ...conditions: SQL[]): Promise<TrackedMessage[]> {
  const { externalId, uid, failedAt, refusedBy } = imapMessages;
  return getDb()
    .select({ externalId, uid, failedAt, refusedBy })
    .from(imapMessages)
    .where(and(eq(imapMessages.integrationId, integrationId), ...conditions))
    .orderBy(asc(failedAt));
}

const isPresent = (message: TrackedMessage): message is PresentMessage => message.uid !== null;

export async function listTrackedMessages(integrationId: number): Promise<PresentMessage[]> {
  return (await findMessages(integrationId)).filter((message) => isPresent(message));
}

/** Those that could not be read, the one that waited longest first. */
export async function listFailedMessages(integrationId: number): Promise<PresentMessage[]> {
  return (await findMessages(integrationId, isNotNull(imapMessages.failedAt))).filter((message) =>
    isPresent(message),
  );
}

/** Messages that are no longer among all mail, but were still in the bin or in spam. */
export function listDiscardedMessages(integrationId: number): Promise<TrackedMessage[]> {
  return findMessages(integrationId, isNull(imapMessages.uid));
}

export async function forgetMessages(integrationId: number, externalIds: string[]): Promise<void> {
  for (const part of chunk(externalIds)) {
    await getDb()
      .delete(imapMessages)
      .where(
        and(eq(imapMessages.integrationId, integrationId), inArray(imapMessages.externalId, part)),
      );
  }
}
