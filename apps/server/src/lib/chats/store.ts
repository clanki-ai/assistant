import type { ToolCallKey, ToolCallRecord, ToolCallState, ToolCallStore } from "@clanki/providers";
import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { z } from "zod";

import { getDb } from "@clanki/db";
import {
  chatImages,
  chatMessages as messages,
  chats,
  chatToolCalls as toolCalls,
} from "@clanki/db/schema";
import { AppError } from "@clanki/contracts/errors";

import { closeToolCall, INTERRUPTED } from "@clanki/contracts/chats/turn-events";
import {
  type Chat,
  type ChatMessage,
  type ChatPart,
  type StoredPart,
  storedPartSchema,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";

/** Saves every state before the gate acts on it. See `ToolGate` in `@clanki/providers`. */
export const chatToolCallStore: ToolCallStore = {
  async add({ sessionId, callId, name, input, state }: ToolCallRecord) {
    const added = await getDb()
      .insert(toolCalls)
      .values({ chatId: sessionId, callId, name, input: JSON.stringify(input), state })
      .onConflictDoNothing()
      .returning({ callId: toolCalls.callId });
    return added.length > 0;
  },

  // One statement, so two answers that arrive together cannot both succeed.
  async move(
    { sessionId, callId }: ToolCallKey,
    from: ToolCallState,
    to: ToolCallState,
    result?: string,
  ) {
    const moved = await getDb()
      .update(toolCalls)
      .set({ state: to, ...(result === undefined ? {} : { result }) })
      .where(
        and(
          eq(toolCalls.chatId, sessionId),
          eq(toolCalls.callId, callId),
          eq(toolCalls.state, from),
        ),
      )
      .returning({ callId: toolCalls.callId });
    return moved.length > 0;
  },
};

type ChatRow = typeof chats.$inferSelect;

export async function findChatRow(chatId: string, userId: string): Promise<ChatRow> {
  const rows = await getDb()
    .select()
    .from(chats)
    .where(and(eq(chats.id, chatId), eq(chats.userId, userId)));
  const row = rows.at(0);
  if (!row) {
    throw new AppError("This chat does not exist", "chat_not_found", 404);
  }
  return row;
}

export async function listChatRows(userId: string): Promise<ChatRow[]> {
  return getDb()
    .select()
    .from(chats)
    .where(eq(chats.userId, userId))
    .orderBy(desc(chats.updatedAt), desc(chats.createdAt));
}

function parseJson(value: string): unknown {
  return JSON.parse(value);
}

export async function loadChat({
  id,
  title,
  provider,
}: Pick<ChatRow, "id" | "title" | "provider">): Promise<Chat> {
  const db = getDb();
  const [messageRows, callRows] = await db.batch([
    db.select().from(messages).where(eq(messages.chatId, id)).orderBy(asc(messages.id)),
    db.select().from(toolCalls).where(eq(toolCalls.chatId, id)),
  ]);
  const calls = new Map(callRows.map((call) => [call.callId, call]));

  return {
    id,
    title,
    provider,
    messages: messageRows.map((row): ChatMessage => {
      const parts = z
        .array(storedPartSchema)
        .parse(parseJson(row.parts))
        .flatMap((part): ChatPart[] => {
          if (part.type !== "tool-call") {
            return [part];
          }
          const call = calls.get(part.id);
          return call
            ? [{ ...part, name: call.name, input: parseJson(call.input), state: call.state }]
            : [];
        });
      return {
        id: row.id,
        role: row.role,
        status: row.status,
        error: row.error === null ? null : { code: row.errorCode ?? "failed", message: row.error },
        parts: row.status === "running" ? parts : parts.map((part) => closeToolCall(part)),
      };
    }),
  };
}

function toStoredParts(parts: readonly ChatPart[]): string {
  // Leaves out what the other tables hold.
  return JSON.stringify(parts.map((part): StoredPart => storedPartSchema.parse(part)));
}

/** Saves the message of the user together with the start of the answer, whose id it returns. */
export async function saveUserMessage(
  chat: { id: string } | typeof chats.$inferInsert,
  { text, images }: UserMessageInput,
): Promise<number> {
  const db = getDb();
  const chatId = chat.id;
  const storedImages = images.map(({ mimeType, data }) => ({
    id: crypto.randomUUID(),
    chatId,
    mimeType,
    data: Buffer.from(data, "base64"),
  }));
  const parts: ChatPart[] = [
    ...storedImages.map(({ id }) => ({ type: "image" as const, id })),
    ...(text ? [{ type: "text" as const, text }] : []),
  ];

  const [answers] = await db
    .batch([
      "userId" in chat
        ? db.insert(chats).values(chat)
        : db.update(chats).set({ updatedAt: new Date() }).where(eq(chats.id, chatId)),
      ...storedImages.map((image) => db.insert(chatImages).values(image)),
      db
        .insert(messages)
        .values({ chatId, role: "user", status: "done", parts: toStoredParts(parts) }),
      db
        .insert(messages)
        .values({ chatId, role: "assistant", status: "running", parts: "[]" })
        .returning({ id: messages.id }),
    ])
    .then((results) => results.slice(-1));
  return z.tuple([z.object({ id: z.number() })]).parse(answers)[0].id;
}

export async function saveAnswerParts({ id, parts }: ChatMessage): Promise<void> {
  await getDb()
    .update(messages)
    .set({ parts: toStoredParts(parts) })
    .where(eq(messages.id, id));
}

/** Leaves no call open: also not when saving its last state failed. */
function closeToolCalls(chatId?: string) {
  const db = getDb();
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

export async function saveAnswer(
  chatId: string,
  answer: ChatMessage,
  { isSaved }: { isSaved: boolean },
): Promise<void> {
  const db = getDb();
  await db.batch([
    db
      .update(messages)
      .set({
        parts: toStoredParts(answer.parts),
        status: answer.status,
        errorCode: answer.error?.code ?? null,
        error: answer.error?.message ?? null,
      })
      .where(eq(messages.id, answer.id)),
    db.update(chats).set({ isSaved, updatedAt: new Date() }).where(eq(chats.id, chatId)),
    ...closeToolCalls(chatId),
  ]);
}

/** Ends answers that nobody writes any more: all when the server starts, or those of one chat. */
export async function endInterruptedAnswers(chatId?: string): Promise<void> {
  const db = getDb();
  await db.batch([
    db
      .update(messages)
      .set({
        status: "failed",
        errorCode: INTERRUPTED.code,
        error: INTERRUPTED.message,
      })
      .where(
        and(
          eq(messages.status, "running"),
          chatId === undefined ? undefined : eq(messages.chatId, chatId),
        ),
      ),
    ...closeToolCalls(chatId),
  ]);
}

export async function deleteChatRow(chatId: string): Promise<void> {
  await getDb().delete(chats).where(eq(chats.id, chatId));
}

export async function findChatImage(chatId: string, imageId: string) {
  const images = await getDb()
    .select()
    .from(chatImages)
    .where(and(eq(chatImages.id, imageId), eq(chatImages.chatId, chatId)));
  const image = images.at(0);
  if (!image) {
    throw new AppError("This image does not exist", "image_not_found", 404);
  }
  return image;
}
