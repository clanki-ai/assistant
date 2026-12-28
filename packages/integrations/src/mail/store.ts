import { and, asc, eq, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { BatchItem } from "drizzle-orm/batch";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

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

const messageStateSchema = Schema.Union([
  Schema.Struct({ type: Schema.Literal("imported") }),
  /** It is tried again in the careful way, a day after `at`. */
  Schema.Struct({ type: Schema.Literal("failed"), at: Schema.Date }),
  /**
   * The careful way refused it, which it also does to good messages with very many parts. So the
   * normal way gets one try, as soon as possible, and decides whether this version can never read it.
   */
  Schema.Struct({ type: Schema.Literal("lastTry") }),
  /** Both ways failed, the last time at `at`. Only another `READER_VERSION` than `by` tries again. */
  Schema.Struct({ type: Schema.Literal("refused"), at: Schema.Date, by: Schema.Int }),
]);
export type MessageState = typeof messageStateSchema.Type;
const readState = Schema.decodeUnknownSync(messageStateSchema);

export type TrackedMessage = {
  externalId: string;
  /** Null for a message in the bin or in spam. */
  uid: number | null;
  state: MessageState;
};
export type PresentMessage = TrackedMessage & { uid: number };

/** SQLite limits how many values one statement may have. */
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
      .values(
        part.map(({ externalId, uid, state }) => ({
          integrationId,
          externalId,
          uid,
          state: state.type,
          failedAt: "at" in state ? state.at : null,
          refusedBy: "by" in state ? state.by : null,
        })),
      )
      .onConflictDoUpdate({
        target: [imapMessages.integrationId, imapMessages.externalId],
        set: {
          uid: sql`excluded.uid`,
          state: sql`excluded.state`,
          failedAt: sql`excluded.failed_at`,
          refusedBy: sql`excluded.refused_by`,
        },
      }),
  );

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

/** The last tries come first, because they have no `failedAt`. */
const findMessages = Effect.fnUntraced(function* (integrationId: number, ...conditions: SQL[]) {
  const { externalId, uid, state, failedAt, refusedBy } = imapMessages;
  const rows = yield* query((db) =>
    db
      .select({ externalId, uid, state: { type: state, at: failedAt, by: refusedBy } })
      .from(imapMessages)
      .where(and(eq(imapMessages.integrationId, integrationId), ...conditions))
      .orderBy(asc(failedAt)),
  );
  return rows.map((row): TrackedMessage => ({ ...row, state: readState(row.state) }));
});

const isPresent = (message: TrackedMessage): message is PresentMessage => message.uid !== null;

const onlyPresent = Effect.map((messages: TrackedMessage[]) =>
  messages.filter((message) => isPresent(message)),
);

export const listTrackedMessages = (integrationId: number) =>
  onlyPresent(findMessages(integrationId));

export const listFailedMessages = (integrationId: number) =>
  onlyPresent(findMessages(integrationId, ne(imapMessages.state, "imported")));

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
