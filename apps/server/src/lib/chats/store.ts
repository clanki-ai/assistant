import type { ToolCallStore } from "@clanki/providers";
import {
  and,
  asc,
  desc,
  eq,
  gt,
  inArray,
  lt,
  lte,
  max,
  min,
  not,
  or,
  type SQL,
  sql,
} from "drizzle-orm";
import { alias } from "drizzle-orm/sqlite-core";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import { type Database, Db, query } from "@clanki/db/service";
import {
  chatAttachments,
  chatMessages as messages,
  chats,
  chatToolCalls as toolCalls,
} from "@clanki/db/schema";
import { AppError } from "@clanki/contracts/errors";

import { notifyPhones } from "#/lib/notifications.ts";
import {
  type QuestionPart,
  type QuestionReply,
  questionsSchema,
  storedReplySchema,
} from "@clanki/contracts/chats/questions";
import { previewAnswer } from "./preview.ts";
import { readText } from "./read-text.ts";
import { planTaskRetry } from "./task-retries.ts";
import {
  CLOSED_AS,
  type QuestionStep,
  type ToolCallStep,
} from "@clanki/contracts/chats/call-steps";
import { INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import { chatFileMimeTypeSchema } from "@clanki/contracts/chats/files";
import { chatImageMimeTypeSchema } from "@clanki/contracts/chats/images";
import { isSilent } from "@clanki/contracts/chats/silence";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { toolOriginSchema } from "@clanki/contracts/chats/tool-calls";
import {
  type Chat,
  type ChatMessage,
  type ChatPart,
  storedPartSchema,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";

/**
 * One statement that checks where the step begins, so two answers that arrive together cannot both
 * succeed.
 */
const takeStep = (
  db: Database,
  which: SQL | undefined,
  ...[from, to, result]: [...(ToolCallStep | QuestionStep), result?: string]
) =>
  db
    .update(toolCalls)
    .set({ state: to, ...(result === undefined ? {} : { result }) })
    .where(and(which, eq(toolCalls.state, from)))
    .returning({ id: toolCalls.callId });

const isCall = (chatId: string, callId: string) =>
  and(eq(toolCalls.chatId, chatId), eq(toolCalls.callId, callId));

/** Not by the id of the session, because a chat that moved to another provider has a new one. */
export const createToolCallStore = Effect.fnUntraced(function* (chatId: string) {
  const db = yield* Db;
  const store: ToolCallStore = {
    add: ({ callId, name, origin, input, state }) =>
      db
        .query((database) =>
          database
            .insert(toolCalls)
            .values({
              chatId,
              callId,
              name,
              origin: origin ? JSON.stringify(origin) : null,
              input: JSON.stringify(input),
              state,
            })
            .onConflictDoNothing()
            .returning({ callId: toolCalls.callId }),
        )
        .pipe(Effect.map((added) => added.length > 0)),

    move: ({ callId }, ...step) =>
      db
        .query((database) => takeStep(database, isCall(chatId, callId), ...step))
        .pipe(Effect.map((moved) => moved.length > 0)),

    addSearchResults: ({ callId }, addresses) =>
      db
        .query((database) =>
          database
            .update(toolCalls)
            .set({ result: addresses.join("\n") })
            .where(and(isCall(chatId, callId), eq(toolCalls.name, "web_search"))),
        )
        .pipe(Effect.asVoid),
  };
  return store;
});

export type ChatRow = typeof chats.$inferSelect;

/** Written like the condition of its index, or SQLite would read all messages. */
const isWaiting = sql`${messages.status} = 'waiting'`;

const parents = alias(chats, "parents");
/** A chat that was started over stays in the database, but is closed. */
const isOpen = or(eq(chats.isThread, true), eq(parents.isThread, true));

const parseInserted = Schema.decodeUnknownSync(Schema.Tuple([Schema.Struct({ id: Schema.Int })]));
const parseImageType = Schema.decodeUnknownSync(chatImageMimeTypeSchema);
const parseFileType = Schema.decodeUnknownSync(chatFileMimeTypeSchema);
const parseOrigin = Schema.decodeUnknownSync(Schema.fromJsonString(toolOriginSchema));
const parseQuestions = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ questions: questionsSchema })),
);
const parseReply = Schema.decodeUnknownSync(Schema.fromJsonString(storedReplySchema));
const parseStoredParts = Schema.decodeUnknownSync(Schema.Array(storedPartSchema));

class ChatNotFound extends AppError {
  readonly _tag = "ChatNotFound";

  constructor() {
    super("This chat does not exist", "chat_not_found", 404);
  }
}

class MessageNotWaiting extends AppError {
  readonly _tag = "MessageNotWaiting";

  constructor() {
    super("The assistant has this message already", "message_not_waiting", 409);
  }
}

class ImageNotFound extends AppError {
  readonly _tag = "ImageNotFound";

  constructor() {
    super("This image does not exist", "image_not_found", 404);
  }
}

export const findThreadRow = (userId: string) =>
  query((db) =>
    db
      .select()
      .from(chats)
      .where(and(eq(chats.userId, userId), eq(chats.isThread, true))),
  ).pipe(Effect.map((rows) => rows.at(0) ?? null));

/** The thread or one of its tasks. */
export const findChatRow = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const rows = yield* query((db) =>
    db
      .select({ chat: chats })
      .from(chats)
      .leftJoin(parents, eq(parents.id, chats.parentId))
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId), isOpen)),
  );
  return rows.at(0)?.chat ?? (yield* Effect.fail(new ChatNotFound()));
});

export const hasChat = (chatId: string) =>
  query((db) => db.$count(chats, eq(chats.id, chatId))).pipe(Effect.map((count) => count > 0));

export const saveEmptyThread = (thread: typeof chats.$inferInsert) =>
  query((db) => db.insert(chats).values(thread));

export const closeThread = (chatId: string) =>
  query((db) => db.update(chats).set({ isThread: false }).where(eq(chats.id, chatId)));

export const listTaskRows = (parentId: string) =>
  query((db) =>
    db.select().from(chats).where(eq(chats.parentId, parentId)).orderBy(asc(chats.createdAt)),
  );

/** With how their last answer ended, or `running`. */
export const loadTasks = (parentId: string) =>
  query((db) =>
    db
      .select({
        id: chats.id,
        callId: chats.parentCallId,
        title: chats.title,
        status: messages.status,
      })
      .from(chats)
      .innerJoin(
        messages,
        eq(
          messages.id,
          db
            .select({ id: max(messages.id) })
            .from(messages)
            .where(and(eq(messages.chatId, chats.id), eq(messages.role, "assistant"))),
        ),
      )
      .where(eq(chats.parentId, parentId))
      .orderBy(asc(chats.createdAt)),
  );

export const listChatsWithWaitingMessages = query((db) =>
  db
    .select({ id: chats.id, userId: chats.userId })
    .from(messages)
    .innerJoin(chats, eq(chats.id, messages.chatId))
    .leftJoin(parents, eq(parents.id, chats.parentId))
    .where(and(isWaiting, isOpen))
    .groupBy(chats.id)
    .orderBy(asc(min(messages.id))),
);

export const hasWaitingMessages = (chatId: string, role?: "user") =>
  query((db) =>
    db.$count(
      messages,
      and(isWaiting, eq(messages.chatId, chatId), role && eq(messages.role, role)),
    ),
  ).pipe(Effect.map((count) => count > 0));

/** For a thread that knows already how this task ended. Returns the messages that it took back. */
export const dropWaitingReports = Effect.fnUntraced(function* ({
  id,
  parentId,
}: Pick<ChatRow, "id" | "parentId">) {
  if (parentId === null) {
    return [];
  }
  const rows = yield* query((db) =>
    db
      .select({ id: messages.id, parts: messages.parts })
      .from(messages)
      .where(and(isWaiting, eq(messages.chatId, parentId))),
  );
  const ids = rows.flatMap((row) =>
    parseStoredParts(JSON.parse(row.parts)).some(
      (part) => part.type === "report" && part.taskId === id,
    )
      ? row.id
      : [],
  );
  yield* query((db) => db.delete(messages).where(inArray(messages.id, ids)));
  return ids;
});

/** Only one of the user. What Clanki adds is not theirs to take back. */
export const removeWaitingMessage = Effect.fnUntraced(function* (chatId: string, id: number) {
  const removed = yield* query((db) =>
    db
      .delete(messages)
      .where(
        and(isWaiting, eq(messages.id, id), eq(messages.chatId, chatId), eq(messages.role, "user")),
      )
      .returning({ parts: messages.parts }),
  );
  const [message] = removed;
  if (!message) {
    return yield* Effect.fail(new MessageNotWaiting());
  }
  const attachmentIds = parseStoredParts(JSON.parse(message.parts)).flatMap((part) =>
    part.type === "image" || part.type === "file" ? part.id : [],
  );
  yield* query((db) =>
    db.delete(chatAttachments).where(inArray(chatAttachments.id, attachmentIds)),
  );
});

/** Questions are in the same table as the calls, because the AI asks them with a tool as well. */
function toQuestionPart({
  callId,
  input,
  state,
  result,
}: typeof toolCalls.$inferSelect): QuestionPart {
  return {
    type: "question",
    id: callId,
    ...parseQuestions(input),
    state:
      state === "waiting" || state === "open"
        ? state
        : state === "finished"
          ? "answered"
          : "cancelled",
    reply: state === "finished" ? parseReply(result) : null,
  };
}

/** Returns those that the user did not answer meanwhile. */
export const leaveQuestionsOpen = (chatId: string, ids: readonly string[]) =>
  query((db) =>
    takeStep(
      db,
      and(eq(toolCalls.chatId, chatId), inArray(toolCalls.callId, ids)),
      "waiting",
      "open",
    ),
  );

export const findOpenQuestions = Effect.fnUntraced(function* (chatId: string, id: string) {
  const [call] = yield* query((db) =>
    db
      .select()
      .from(toolCalls)
      .where(and(isCall(chatId, id), eq(toolCalls.state, "open"))),
  );
  return call ? toQuestionPart(call).questions : null;
});

/** Also of one that was open until this reply moved the chat to another provider. */
export const saveLateReply = (chatId: string, id: string, reply: QuestionReply) =>
  query((db) =>
    db.batch([
      takeStep(db, isCall(chatId, id), "open", "finished", JSON.stringify(reply)),
      takeStep(db, isCall(chatId, id), "cancelled", "finished", JSON.stringify(reply)),
    ]),
  );

/** Those of earlier answers. The user can still answer those in `asked`, also when they are left open. */
export const closeOlderQuestions = (chatId: string, asked: readonly string[]) =>
  query((db) =>
    takeStep(
      db,
      and(eq(toolCalls.chatId, chatId), not(inArray(toolCalls.callId, asked))),
      "open",
      "cancelled",
    ),
  ).pipe(Effect.map((closed) => closed.length > 0));

export type MessageRange =
  | { after: number }
  /** Starts earlier when something before it can still change, and at `from` at the latest. */
  | { last: number; from?: number | undefined };

/** Null when there are not that many messages before it. */
const findPageStart = (chatId: string, last: number, before?: number) =>
  query((db) =>
    db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(
          eq(messages.chatId, chatId),
          before === undefined ? undefined : lt(messages.id, before),
        ),
      )
      .orderBy(desc(messages.id))
      .limit(1)
      .offset(last - 1),
  ).pipe(Effect.map((rows) => rows.at(0)?.id ?? null));

const hasMessageUpTo = (chatId: string, id: number) =>
  query((db) =>
    db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.chatId, chatId), lte(messages.id, id)))
      .limit(1),
  ).pipe(Effect.map((rows) => rows.length > 0));

/** A question that the user can still answer, or a message that waits. Null when there is none. */
const findUnsettled = Effect.fnUntraced(function* (chatId: string) {
  const [open, waiting] = yield* query((db) =>
    db.batch([
      db
        .select({ id: toolCalls.callId })
        .from(toolCalls)
        .where(and(eq(toolCalls.chatId, chatId), eq(toolCalls.state, "open"))),
      db
        .select({ id: min(messages.id) })
        .from(messages)
        .where(and(isWaiting, eq(messages.chatId, chatId))),
    ]),
  );
  const ids = open.map(({ id }) => id);
  const asking =
    ids.length === 0
      ? []
      : yield* query((db) =>
          db
            .select({ id: min(messages.id) })
            .from(messages)
            .where(
              and(
                eq(messages.chatId, chatId),
                sql`exists (select 1 from json_each(${messages.parts}) as part where ${inArray(sql`json_extract(part.value, '$.id')`, ids)})`,
              ),
            ),
        );
  const found = [...waiting, ...asking].flatMap(({ id }) => id ?? []);
  return found.length === 0 ? null : Math.min(...found);
});

/** Without `only`, all messages. */
const loadMessages = Effect.fnUntraced(function* (chatId: string, only?: SQL) {
  const inRange = and(eq(messages.chatId, chatId), only);
  const [messageRows, callRows] = yield* query((db) =>
    db.batch([
      db.select().from(messages).where(inRange).orderBy(asc(messages.id)),
      db
        .select()
        .from(toolCalls)
        .where(
          and(
            eq(toolCalls.chatId, chatId),
            only &&
              sql`${toolCalls.callId} in (select json_extract(part.value, '$.id') from ${messages}, json_each(${messages.parts}) as part where ${inRange})`,
          ),
        ),
    ]),
  );
  const calls = new Map(callRows.map((call) => [call.callId, call]));
  return messageRows.map((row): ChatMessage => {
    const parts = parseStoredParts(JSON.parse(row.parts)).flatMap((part): ChatPart[] => {
      if (part.type !== "tool-call" && part.type !== "question") {
        return [part];
      }
      const call = calls.get(part.id);
      if (!call) {
        return [];
      }
      const { name, state, origin } = call;
      // Only a question can be open.
      if (part.type === "question" || state === "open") {
        return [toQuestionPart(call)];
      }
      return [
        {
          ...part,
          name,
          ...(origin !== null && { origin: parseOrigin(origin) }),
          input: JSON.parse(call.input),
          state,
        },
      ];
    });
    return {
      id: row.id,
      role: row.role,
      status: row.status,
      createdAt: row.createdAt,
      error:
        row.error === null
          ? null
          : {
              code: row.errorCode ?? "failed",
              message: row.error,
              ...(row.errorResetsAt && { resetsAt: row.errorResetsAt }),
            },
      parts,
    };
  });
});

export const loadOlderMessages = Effect.fnUntraced(function* (
  chatId: string,
  { before, last }: { before: number; last: number },
) {
  const start = yield* findPageStart(chatId, last + 1, before);
  const older = yield* loadMessages(
    chatId,
    and(lt(messages.id, before), start === null ? undefined : gt(messages.id, start)),
  );
  return { messages: older, hasOlder: start !== null };
});

export const loadChat = Effect.fnUntraced(function* (
  {
    id,
    title,
    provider,
    model,
    nextProvider,
    nextModel,
    parentId,
  }: Pick<
    ChatRow,
    "id" | "title" | "provider" | "model" | "nextProvider" | "nextModel" | "parentId"
  >,
  range?: MessageRange,
) {
  const chat = {
    id,
    title,
    ...(nextProvider === null ? { provider, model } : { provider: nextProvider, model: nextModel }),
    parentId,
  };
  if (range === undefined || "after" in range) {
    const all: Chat = {
      ...chat,
      messages: yield* loadMessages(id, range && gt(messages.id, range.after)),
    };
    return all;
  }
  // One more than the page, which tells whether there are older ones.
  const before = yield* findPageStart(id, range.last + 1);
  const start =
    before === null
      ? null
      : Math.min(
          before,
          ...[yield* findUnsettled(id), range.from].flatMap((from) =>
            from === null || from === undefined ? [] : from - 1,
          ),
        );
  const loaded = yield* loadMessages(id, start === null ? undefined : gt(messages.id, start));
  const page: Chat = {
    ...chat,
    messages: loaded,
    hasOlder: start !== null && (yield* hasMessageUpTo(id, start)),
  };
  return page;
});

function toStoredParts(parts: readonly ChatPart[]): string {
  // Leaves out what the other tables hold.
  return JSON.stringify(parseStoredParts(parts));
}

export type NewMessage = UserMessageInput & { role: "user" | "clanki" };

function toMessage(chatId: string, { role, text, images, files }: NewMessage) {
  const toStored = ({ mimeType, data }: { mimeType: string; data: string }) => ({
    id: crypto.randomUUID(),
    chatId,
    mimeType,
    data: Buffer.from(data, "base64"),
  });
  const storedImages = images.map(toStored);
  const storedFiles = files.map((file) => ({ name: file.name, row: toStored(file) }));
  const parts: ChatPart[] = [
    ...storedImages.map(({ id }) => ({ type: "image" as const, id })),
    ...storedFiles.map(({ name, row }) => ({ type: "file" as const, id: row.id, name })),
    ...(text ? [{ type: "text" as const, text }] : []),
  ];
  return { role, parts, attachments: [...storedImages, ...storedFiles.map(({ row }) => row)] };
}

/** For when the assistant is free. */
export const saveWaitingMessage = Effect.fnUntraced(function* (
  chatId: string,
  message: NewMessage,
) {
  const { role, parts, attachments } = toMessage(chatId, message);
  const createdAt = new Date();
  const [inserted] = yield* query((db) =>
    db.batch([
      db
        .insert(messages)
        .values({ chatId, role, status: "waiting", parts: toStoredParts(parts), createdAt })
        .returning({ id: messages.id }),
      ...attachments.map((row) => db.insert(chatAttachments).values(row)),
    ]),
  );
  const { id } = parseInserted(inserted)[0];
  const saved: ChatMessage = { id, role, status: "waiting", error: null, parts, createdAt };
  return saved;
});

/** What an answer can change in a chat that exists. */
type ChatChange = Pick<
  ChatRow,
  | "id"
  | "provider"
  | "model"
  | "nextProvider"
  | "nextModel"
  | "sessionId"
  | "needsHandover"
  | "isSaved"
>;

/**
 * Starts an answer to the waiting messages and the new one. They stop waiting in the same batch, so
 * the AI gets none of them twice. With `switchedTo`, they are the first ones for another provider.
 */
export const saveAnswerStart = Effect.fnUntraced(function* (
  chat: ChatChange | typeof chats.$inferInsert,
  waiting: readonly ChatMessage[],
  message: NewMessage | null,
  switchedTo: string | null,
) {
  const chatId = chat.id;
  const added = message && toMessage(chatId, message);
  const [firstWaiting] = waiting;
  const switched: ChatPart[] = switchedTo === null ? [] : [{ type: "switch", to: switchedTo }];
  const results = yield* query((db) =>
    db.batch([
      "userId" in chat
        ? db.insert(chats).values(chat)
        : db
            .update(chats)
            .set({ ...chat, notesHash: null, updatedAt: new Date() })
            .where(eq(chats.id, chatId)),
      db
        .update(messages)
        .set({ status: "done" })
        .where(
          inArray(
            messages.id,
            waiting.map(({ id }) => id),
          ),
        ),
      ...(switchedTo === null
        ? []
        : [takeStep(db, eq(toolCalls.chatId, chatId), "open", "cancelled")]),
      ...(firstWaiting && switchedTo !== null
        ? [
            db
              .update(messages)
              .set({ parts: toStoredParts([...switched, ...firstWaiting.parts]) })
              .where(eq(messages.id, firstWaiting.id)),
          ]
        : []),
      ...(added
        ? [
            ...added.attachments.map((row) => db.insert(chatAttachments).values(row)),
            db.insert(messages).values({
              chatId,
              role: added.role,
              status: "done",
              parts: toStoredParts(firstWaiting ? added.parts : [...switched, ...added.parts]),
            }),
          ]
        : []),
      db
        .insert(messages)
        .values({ chatId, role: "assistant", status: "running", parts: "[]" })
        .returning({ id: messages.id }),
    ]),
  );
  return {
    answerId: parseInserted(results.at(-1))[0].id,
    asked: added ? [...waiting, added] : waiting,
  };
});

/** In the order of these messages. */
export const loadAttachments = Effect.fnUntraced(function* (
  asked: ReadonlyArray<Pick<ChatMessage, "parts">>,
) {
  const parts = asked.flatMap((message) =>
    message.parts.filter((part) => part.type === "image" || part.type === "file"),
  );
  const ids = parts.map(({ id }) => id);
  const rows = yield* query((db) =>
    db.select().from(chatAttachments).where(inArray(chatAttachments.id, ids)),
  );
  const stored = new Map(rows.map((row) => [row.id, row]));
  const images: Array<UserMessageInput["images"][number]> = [];
  const files: Array<UserMessageInput["files"][number]> = [];
  for (const part of parts) {
    const row = stored.get(part.id);
    if (!row) {
      continue;
    }
    const data = row.data.toString("base64");
    if (part.type === "image") {
      images.push({ mimeType: parseImageType(row.mimeType), data });
    } else {
      files.push({ name: part.name, mimeType: parseFileType(row.mimeType), data });
    }
  }
  return { images, files };
});

export const saveAnswerParts = ({ id, parts }: ChatMessage) =>
  query((db) =>
    db
      .update(messages)
      .set({ parts: toStoredParts(parts) })
      .where(eq(messages.id, id)),
  );

function closeToolCalls(db: Database, chatId?: string) {
  const inChat = chatId === undefined ? undefined : eq(toolCalls.chatId, chatId);
  return [
    takeStep(db, inChat, "waiting", CLOSED_AS.waiting),
    takeStep(db, inChat, "ready", CLOSED_AS.ready),
    takeStep(db, inChat, "running", CLOSED_AS.running, "Nobody knows whether this took effect."),
  ] as const;
}

const createReport = (
  { id, title }: Pick<ChatRow, "id" | "title">,
  status: TaskReport["status"],
  error: ChatMessage["error"],
  parts: Parameters<typeof readText>[0],
): TaskReport => ({
  type: "report",
  taskId: id,
  title,
  status,
  error: error?.message ?? null,
  text: readText(parts),
});

/** How an answer of a task ended waits in the thread, like any other message. */
const insertReport = (db: Database, threadId: string, report: TaskReport) =>
  db
    .insert(messages)
    .values({
      chatId: threadId,
      role: "clanki",
      status: "waiting",
      parts: toStoredParts([report]),
    })
    .returning({ id: messages.id });

export type EndedAnswer = ChatMessage & { status: TaskReport["status"] };

/** Returns the report that now waits in the thread, or null when there is none. */
export const saveAnswer = Effect.fnUntraced(function* (
  chat: Pick<ChatRow, "id" | "userId" | "title" | "parentId">,
  answer: EndedAnswer,
  {
    isReplaced,
    isBackground,
    retryAt,
    ...saved
  }: Pick<ChatRow, "isSaved" | "notesHash" | "needsHandover"> & {
    isReplaced: boolean;
    isBackground: boolean;
    retryAt: Date | null;
  },
) {
  const { id: chatId, parentId } = chat;
  const { status, error, parts } = answer;
  const report =
    parentId !== null && !isReplaced
      ? { threadId: parentId, part: createReport(chat, status, error, parts) }
      : null;
  const results = yield* query((db) =>
    db.batch([
      db
        .update(messages)
        .set({
          parts: toStoredParts(parts),
          status,
          errorCode: error?.code ?? null,
          error: error?.message ?? null,
          errorResetsAt: error?.resetsAt ?? null,
        })
        .where(eq(messages.id, answer.id)),
      db
        .update(chats)
        .set({ ...saved, updatedAt: new Date() })
        .where(eq(chats.id, chatId)),
      ...closeToolCalls(db, chatId),
      // The answer to the report of a task notifies instead.
      ...(isBackground && status === "done" && parentId === null && !isReplaced && !isSilent(answer)
        ? [notifyPhones(db, { chatId, about: "answer", text: previewAnswer(parts) })]
        : []),
      ...(retryAt
        ? [planTaskRetry(db, { taskId: chatId, userId: chat.userId, answerId: answer.id }, retryAt)]
        : []),
      ...(report ? [insertReport(db, report.threadId, report.part)] : []),
    ]),
  );
  if (!report) {
    return null;
  }
  const message: ChatMessage = {
    id: parseInserted(results.at(-1))[0].id,
    role: "clanki",
    status: "waiting",
    error: null,
    parts: [report.part],
    createdAt: new Date(),
  };
  return { threadId: report.threadId, message };
});

export const endInterruptedAnswers = Effect.fnUntraced(function* (chatId?: string) {
  const isInterrupted = and(
    eq(messages.status, "running"),
    chatId === undefined ? undefined : eq(messages.chatId, chatId),
  );
  const interrupted = yield* query((db) =>
    db
      .select({ chat: chats, parts: messages.parts })
      .from(messages)
      .innerJoin(chats, eq(chats.id, messages.chatId))
      .where(isInterrupted),
  );
  yield* query((db) =>
    db.batch([
      db
        .update(messages)
        .set({ status: "failed", errorCode: INTERRUPTED.code, error: INTERRUPTED.message })
        .where(isInterrupted),
      ...interrupted.flatMap(({ chat, parts }) =>
        chat.parentId === null
          ? []
          : insertReport(
              db,
              chat.parentId,
              createReport(chat, "failed", INTERRUPTED, parseStoredParts(JSON.parse(parts))),
            ),
      ),
      ...closeToolCalls(db, chatId),
    ]),
  );
});

export const saveModelChoice = (chatId: string, { provider, model }: ModelChoice) =>
  query((db) =>
    db.update(chats).set({ nextProvider: provider, nextModel: model }).where(eq(chats.id, chatId)),
  );

export const findChatImage = Effect.fnUntraced(function* (chatId: string, imageId: string) {
  const images = yield* query((db) =>
    db
      .select()
      .from(chatAttachments)
      .where(and(eq(chatAttachments.id, imageId), eq(chatAttachments.chatId, chatId))),
  );
  return images.at(0) ?? (yield* Effect.fail(new ImageNotFound()));
});
