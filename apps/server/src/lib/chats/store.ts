import type { ToolCallStore } from "@clanki/providers";
import { and, asc, desc, eq, inArray, isNotNull, isNull, max, sql } from "drizzle-orm";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";

import type { Database } from "@clanki/db";
import {
  chatImages,
  chatMessages as messages,
  chats,
  chatToolCalls as toolCalls,
} from "@clanki/db/schema";
import { Db, query } from "@clanki/db/service";
import { AppError } from "@clanki/contracts/errors";

import { notifyPhones } from "#/lib/notifications.ts";
import {
  type QuestionPart,
  questionReplySchema,
  questionsSchema,
} from "@clanki/contracts/chats/questions";
import { INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import {
  type Chat,
  type ChatMessage,
  type ChatPart,
  storedPartSchema,
  toolOriginSchema,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";

export const chatToolCallStore = Effect.gen(function* () {
  const db = yield* Db;
  const store: ToolCallStore = {
    add: ({ sessionId, callId, name, origin, input, state }) =>
      db
        .query((database) =>
          database
            .insert(toolCalls)
            .values({
              chatId: sessionId,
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

    // One statement, so two answers that arrive together cannot both succeed.
    move: ({ sessionId, callId }, from, to, result) =>
      db
        .query((database) =>
          database
            .update(toolCalls)
            .set({ state: to, ...(result === undefined ? {} : { result }) })
            .where(
              and(
                eq(toolCalls.chatId, sessionId),
                eq(toolCalls.callId, callId),
                eq(toolCalls.state, from),
              ),
            )
            .returning({ callId: toolCalls.callId }),
        )
        .pipe(Effect.map((moved) => moved.length > 0)),
  };
  return store;
});

export type ChatRow = typeof chats.$inferSelect;

/** Written like the condition of its index, or SQLite would read all messages. */
const isDue = sql`${messages.isReportDue}`;

const parseInserted = Schema.decodeUnknownSync(Schema.Tuple([Schema.Struct({ id: Schema.Int })]));
const parseOrigin = Schema.decodeUnknownSync(Schema.fromJsonString(toolOriginSchema));
const parseQuestions = Schema.decodeUnknownSync(
  Schema.fromJsonString(Schema.Struct({ questions: questionsSchema })),
);
const parseReply = Schema.decodeUnknownSync(Schema.fromJsonString(questionReplySchema));
const parseStoredParts = Schema.decodeUnknownSync(Schema.Array(storedPartSchema));

class ChatNotFound extends AppError {
  readonly _tag = "ChatNotFound";

  constructor() {
    super("This chat does not exist", "chat_not_found", 404);
  }
}

class ImageNotFound extends AppError {
  readonly _tag = "ImageNotFound";

  constructor() {
    super("This image does not exist", "image_not_found", 404);
  }
}

export const findChatRow = Effect.fnUntraced(function* (chatId: string, userId: string) {
  const rows = yield* query((db) =>
    db
      .select()
      .from(chats)
      .where(and(eq(chats.id, chatId), eq(chats.userId, userId))),
  );
  return rows.at(0) ?? (yield* Effect.fail(new ChatNotFound()));
});

export const listChatRows = (userId: string) =>
  query((db) =>
    db
      .select()
      .from(chats)
      .where(and(eq(chats.userId, userId), isNull(chats.parentId)))
      .orderBy(desc(chats.updatedAt), desc(chats.createdAt)),
  );

export const listTaskRows = (parentId: string) =>
  query((db) =>
    db.select().from(chats).where(eq(chats.parentId, parentId)).orderBy(asc(chats.createdAt)),
  );

/** With how their last answer ended, or `running`. */
export const loadTasks = (of: { parentId: string } | { userId: string }) =>
  query((db) =>
    db
      .select({
        id: chats.id,
        parentId: chats.parentId,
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
      .where(
        "parentId" in of
          ? eq(chats.parentId, of.parentId)
          : and(eq(chats.userId, of.userId), isNotNull(chats.parentId)),
      )
      .orderBy(asc(chats.createdAt)),
  );

export type DueReport = { messageId: number; report: TaskReport };

/** The chats that still have to hear how an answer of a task ended, longest waiting first. */
export const listChatsWithDueReports = query((db) =>
  db
    .select({ id: chats.parentId, userId: chats.userId })
    .from(messages)
    .innerJoin(chats, eq(chats.id, messages.chatId))
    .where(and(isDue, isNotNull(chats.parentId)))
    .orderBy(asc(messages.id)),
).pipe(
  Effect.map(
    (rows) => new Map(rows.flatMap(({ id, userId }) => (id === null ? [] : [[id, userId]]))),
  ),
);

export const loadDueReports = Effect.fnUntraced(function* (parentId: string) {
  const rows = yield* query((db) =>
    db
      .select({ task: chats, message: messages })
      .from(messages)
      .innerJoin(chats, eq(chats.id, messages.chatId))
      .where(and(isDue, eq(chats.parentId, parentId)))
      .orderBy(asc(messages.id)),
  );
  return rows.flatMap(({ task, message }): DueReport[] =>
    message.status === "running"
      ? []
      : [
          {
            messageId: message.id,
            report: {
              type: "report",
              taskId: task.id,
              title: task.title,
              status: message.status,
              error: message.error,
              text: readText(parseStoredParts(JSON.parse(message.parts))),
            },
          },
        ],
  );
});

export const readText = (parts: ReadonlyArray<typeof storedPartSchema.Type | ChatPart>) =>
  parts
    .flatMap((part) => (part.type === "text" && part.text.trim() !== "" ? [part.text.trim()] : []))
    .join("\n\n");

/** For a chat that knows already how its task ended. */
export const dropDueReports = (taskId: string) =>
  query((db) => db.update(messages).set({ isReportDue: false }).where(eq(messages.chatId, taskId)));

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
    state: state === "waiting" ? "waiting" : state === "finished" ? "answered" : "cancelled",
    reply: state === "finished" ? parseReply(result) : null,
  };
}

export const loadChat = Effect.fnUntraced(function* ({
  id,
  title,
  provider,
  model,
  parentId,
}: Pick<ChatRow, "id" | "title" | "provider" | "model" | "parentId">) {
  const parents =
    parentId === null
      ? []
      : yield* query((db) =>
          db.select({ id: chats.id, title: chats.title }).from(chats).where(eq(chats.id, parentId)),
        );
  const [messageRows, callRows] = yield* query((db) =>
    db.batch([
      db.select().from(messages).where(eq(messages.chatId, id)).orderBy(asc(messages.id)),
      db.select().from(toolCalls).where(eq(toolCalls.chatId, id)),
    ]),
  );
  const calls = new Map(callRows.map((call) => [call.callId, call]));

  const chat: Chat = {
    id,
    title,
    provider,
    model,
    parent: parents[0] ?? null,
    messages: messageRows.map((row): ChatMessage => {
      const parts = parseStoredParts(JSON.parse(row.parts)).flatMap((part): ChatPart[] => {
        if (part.type !== "tool-call" && part.type !== "question") {
          return [part];
        }
        const call = calls.get(part.id);
        if (!call) {
          return [];
        }
        if (part.type === "question") {
          return [toQuestionPart(call)];
        }
        const { name, state, origin } = call;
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
    }),
  };
  return chat;
});

function toStoredParts(parts: readonly ChatPart[]): string {
  // Leaves out what the other tables hold.
  return JSON.stringify(parseStoredParts(parts));
}

export type NewMessage = UserMessageInput &
  ({ role: "user" } | { role: "clanki"; reports: readonly DueReport[] });

/** Reports are marked as told together with the message that has them, so none is told twice. */
export const saveMessage = Effect.fnUntraced(function* (
  chat: { id: string } | typeof chats.$inferInsert,
  message: NewMessage,
) {
  const { role, text, images } = message;
  const reports = message.role === "clanki" ? message.reports : [];
  const chatId = chat.id;
  const storedImages = images.map(({ mimeType, data }) => ({
    id: crypto.randomUUID(),
    chatId,
    mimeType,
    data: Buffer.from(data, "base64"),
  }));
  const parts: ChatPart[] = [
    ...storedImages.map(({ id }) => ({ type: "image" as const, id })),
    ...reports.map(({ report }) => report),
    ...(text ? [{ type: "text" as const, text }] : []),
  ];

  const results = yield* query((db) =>
    db.batch([
      "userId" in chat
        ? db.insert(chats).values(chat)
        : db
            .update(chats)
            .set({ notesHash: null, updatedAt: new Date() })
            .where(eq(chats.id, chatId)),
      ...storedImages.map((image) => db.insert(chatImages).values(image)),
      db.insert(messages).values({ chatId, role, status: "done", parts: toStoredParts(parts) }),
      db
        .update(messages)
        .set({ isReportDue: false })
        .where(
          inArray(
            messages.id,
            reports.map(({ messageId }) => messageId),
          ),
        ),
      db
        .insert(messages)
        .values({ chatId, role: "assistant", status: "running", parts: "[]" })
        .returning({ id: messages.id }),
    ]),
  );
  return parseInserted(results.at(-1))[0].id;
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
    db
      .update(toolCalls)
      .set({ state: "cancelled" })
      .where(and(inChat, inArray(toolCalls.state, ["waiting", "ready"]))),
    db
      .update(toolCalls)
      .set({ state: "failed", result: "Nobody knows whether this took effect." })
      .where(and(inChat, eq(toolCalls.state, "running"))),
  ] as const;
}

/** What ends an answer of a task owes a report to the chat that started it. */
const owesReport = (db: Database) =>
  inArray(
    messages.chatId,
    db.select({ id: chats.id }).from(chats).where(isNotNull(chats.parentId)),
  );

export const saveAnswer = (
  { id: chatId, parentId }: Pick<ChatRow, "id" | "parentId">,
  answer: ChatMessage,
  { isReportDue, ...saved }: Pick<ChatRow, "isSaved" | "notesHash"> & { isReportDue: boolean },
) =>
  query((db) =>
    db.batch([
      db
        .update(messages)
        .set({
          parts: toStoredParts(answer.parts),
          status: answer.status,
          errorCode: answer.error?.code ?? null,
          error: answer.error?.message ?? null,
          errorResetsAt: answer.error?.resetsAt ?? null,
          isReportDue,
        })
        .where(eq(messages.id, answer.id)),
      db
        .update(chats)
        .set({ ...saved, updatedAt: new Date() })
        .where(eq(chats.id, chatId)),
      ...closeToolCalls(db, chatId),
      // The answer to the report of a task notifies instead.
      ...(answer.status === "done" && parentId === null
        ? [notifyPhones(db, { chatId, about: "answer" })]
        : []),
    ]),
  );

export const endInterruptedAnswers = (chatId?: string) =>
  query((db) =>
    db.batch([
      db
        .update(messages)
        .set({
          status: "failed",
          errorCode: INTERRUPTED.code,
          error: INTERRUPTED.message,
          isReportDue: owesReport(db),
        })
        .where(
          and(
            eq(messages.status, "running"),
            chatId === undefined ? undefined : eq(messages.chatId, chatId),
          ),
        ),
      ...closeToolCalls(db, chatId),
    ]),
  );

export const saveChatModel = (chatId: string, model: string) =>
  query((db) => db.update(chats).set({ model }).where(eq(chats.id, chatId)));

export const deleteChatRow = (chatId: string) =>
  query((db) => db.delete(chats).where(eq(chats.id, chatId)));

export const findChatImage = Effect.fnUntraced(function* (chatId: string, imageId: string) {
  const images = yield* query((db) =>
    db
      .select()
      .from(chatImages)
      .where(and(eq(chatImages.id, imageId), eq(chatImages.chatId, chatId))),
  );
  return images.at(0) ?? (yield* Effect.fail(new ImageNotFound()));
});
