import { createHash } from "node:crypto";

import { and, asc, eq } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Semaphore from "effect/Semaphore";

import { AppError } from "@clanki/contracts/errors";
import type { SaveNoteInput } from "@clanki/contracts/notes/types";
import { topics } from "@clanki/contracts/topics";
import { notes } from "@clanki/db/schema";
import { announce } from "@clanki/db/changes";
import { query } from "@clanki/db/service";

/**
 * Of all notes together, as the AI gets them: about 2,000 tokens. Claude Code shows the model at most
 * 10,000 characters of what a hook returns, which is how the notes come back after a summary.
 */
const MAX_CHARACTERS = 8000;

/** From topic to text. */
export type Notes = ReadonlyMap<string, string>;

/** The notes that the AI has in a chat, or null when it may miss some. */
export type KnownNotes = { notes: Map<string, string> | null };

class NotesFull extends AppError {
  readonly _tag = "NotesFull";

  constructor(length: number) {
    super(
      `Not saved. All notes together would have ${length} characters, and ${MAX_CHARACTERS} is the most. Shorten, merge or remove notes first, then save this one again.`,
      "notes_full",
      409,
    );
  }
}

class NoteNotFound extends AppError {
  readonly _tag = "NoteNotFound";

  constructor(topic: string) {
    super(`There is no note with the topic "${topic}"`, "note_not_found", 404);
  }
}

const listLines = (all: Notes) =>
  [...all]
    .map(([topic, text]) => `- ${topic}: ${text}`)
    .toSorted()
    .join("\n");

/** What the AI gets. */
export const describeNotes = (all: Notes) =>
  `<notes>\nYour notes from Clanki, as they are now. These replace any earlier list.\n\n${listLines(all) || "There are no notes."}\n</notes>`;

export const hashNotes = (all: Notes) =>
  createHash("sha256").update(describeNotes(all)).digest("hex");

export const listNotes = (userId: string) =>
  query((db) =>
    db
      .select({ topic: notes.topic, text: notes.text })
      .from(notes)
      .where(eq(notes.userId, userId))
      .orderBy(asc(notes.topic)),
  );

export const loadNotes = (userId: string) =>
  Effect.map(listNotes(userId), (rows) => new Map(rows.map(({ topic, text }) => [topic, text])));

/** One at a time, so that two chats cannot go over the limit together. */
const saving = Semaphore.makeUnsafe(1);

/** Replaces the note with the same topic. */
export const saveNote = Effect.fnUntraced(function* (
  userId: string,
  { topic, text }: SaveNoteInput,
) {
  const { length } = listLines((yield* loadNotes(userId)).set(topic, text));
  if (length > MAX_CHARACTERS) {
    return yield* Effect.fail(new NotesFull(length));
  }
  yield* query(async (db) => {
    await db
      .insert(notes)
      .values({ userId, topic, text })
      .onConflictDoUpdate({ target: [notes.userId, notes.topic], set: { text } });
    announce([topics.notes]);
  });
}, Semaphore.withPermit(saving));

export const removeNote = Effect.fnUntraced(function* (userId: string, topic: string) {
  const removed = yield* query(async (db) => {
    const deleted = await db
      .delete(notes)
      .where(and(eq(notes.userId, userId), eq(notes.topic, topic)))
      .returning({ topic: notes.topic });
    if (deleted.length > 0) {
      announce([topics.notes]);
    }
    return deleted;
  });
  if (removed.length === 0) {
    return yield* Effect.fail(new NoteNotFound(topic));
  }
});
