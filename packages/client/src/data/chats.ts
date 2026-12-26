import * as Effect from "effect/Effect";

import {
  chatApi,
  chatEventsApi,
  chatMessagesApi,
  chatsApi,
  chatStopApi,
  toolCallApi,
} from "@clanki/contracts/api/endpoints";
import { applyTurnEvent, findRunningMessage } from "@clanki/contracts/chats/turn-events";
import {
  type Chat,
  type ChatMessage,
  type ChatStreamEvent,
  chatStreamEventSchema,
  type ToolCallPart,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";

import { defineQuery, forget, invalidate, reload, show, update } from "../cache.ts";
import { allowTime, request, requestEvents } from "../request.ts";

export const isRunning = (chat: Chat) => findRunningMessage(chat) !== undefined;

/** The codes of what the user can fix in the settings of Clanki. */
export const SETUP_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

export type AssistantActivity = {
  isRunning: boolean;
  thinking: string;
  toolCalls: ToolCallPart[];
};

/** What the assistant did or does besides writing. Null when there is nothing to show. */
export function getAssistantActivity({ status, parts }: ChatMessage): AssistantActivity | null {
  const thinking = parts
    .flatMap((part) => (part.type === "reasoning" ? part.text.trim() || [] : []))
    .join("\n\n");
  const toolCalls = parts.filter((part) => part.type === "tool-call");
  const activity = { isRunning: status === "running", thinking, toolCalls };
  return activity.isRunning || thinking || toolCalls.length > 0 ? activity : null;
}

export const TOOL_STATE_LABELS: Record<ToolCallPart["state"], string | null> = {
  waiting: "waiting for your approval",
  ready: "running",
  running: "running",
  finished: null,
  failed: "failed",
  denied: "declined",
  cancelled: "cancelled",
};

export const formatToolLabel = (name: string) => name.replaceAll("_", " ");

export const chatsQuery = defineQuery(() => ({
  load: request(chatsApi, "GET"),
  // Only an open chat has a stream of events.
  refreshEvery: (chats) => (chats.some(({ activity }) => activity !== "idle") ? "3 seconds" : null),
  saved: { name: "chats", schema: chatsApi.endpoints.GET.data },
}));

export const reloadChats = reload(chatsQuery());

function applyStreamEvent(chat: Chat, event: ChatStreamEvent): Chat {
  if (event.type === "chat") {
    return event.chat;
  }
  return {
    ...chat,
    messages: chat.messages.map((message) =>
      message.status === "running" ? applyTurnEvent(message, event) : message,
    ),
  };
}

/** Follows the answer while one is being written. Every stream starts with the whole chat. */
export const chatQuery = defineQuery((chatId: string) => ({
  load: request(chatApi, "GET", { params: { chatId } }),
  staleAfter: 0,
  live: {
    isNeeded: isRunning,
    follow: (change) =>
      requestEvents(chatEventsApi, { chatId }, chatStreamEventSchema, (event) =>
        change((chat) => applyStreamEvent(chat, event)),
      ).pipe(Effect.andThen(invalidate(chatsQuery()))),
  },
  saved: { name: "chat", schema: chatApi.endpoints.GET.data },
}));

export const reloadChat = (chatId: string) => reload(chatQuery(chatId));

/** Starts a chat when there is none yet. */
export const sendMessage = Effect.fnUntraced(function* ({
  chatId,
  message,
}: {
  chatId: string | undefined;
  message: UserMessageInput;
}) {
  const chat = yield* chatId === undefined
    ? request(chatsApi, "POST", { body: message })
    : request(chatMessagesApi, "POST", { params: { chatId }, body: message });
  yield* show(chatQuery(chat.id), chat);
  yield* invalidate(chatsQuery());
  return chat;
});

export const deleteChat = Effect.fnUntraced(function* (chatId: string) {
  yield* request(chatApi, "DELETE", { params: { chatId } });
  yield* forget(chatQuery(chatId));
  yield* update(chatsQuery(), (chats) => chats.filter(({ id }) => id !== chatId));
  yield* invalidate(chatsQuery());
});

// The events of the chat show what these two do.

/** Waits for the program of the AI provider to end. */
export const stopChat = (chatId: string) =>
  request(chatStopApi, "POST", { params: { chatId } }).pipe(allowTime("30 seconds"));

export const decideToolCall = ({
  approved,
  ...params
}: {
  chatId: string;
  callId: string;
  approved: boolean;
}) => request(toolCallApi, "POST", { params, body: { approved } });
