import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";

import {
  chatApi,
  chatEventsApi,
  chatImageApi,
  chatMessagesApi,
  chatQuestionApi,
  chatsApi,
  chatStopApi,
  chatTasksApi,
  toolCallApi,
} from "@clanki/contracts/api/endpoints";
import type { QuestionPart, QuestionReply } from "@clanki/contracts/chats/questions";
import { toReadableName } from "@clanki/contracts/chats/tool-approval/text";
import { getOwnToolLabel } from "@clanki/contracts/chats/tool-labels";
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
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { defineQuery, forget, invalidate, optimistic, reload, show, update } from "../cache.ts";
import { allowTime, request, requestDataUrl, requestEvents } from "../request.ts";

export const isRunning = (chat: Chat) => findRunningMessage(chat) !== undefined;

export const findOpenQuestion = (chat: Chat): QuestionPart | undefined =>
  findRunningMessage(chat)?.parts.find(
    (part): part is QuestionPart => part.type === "question" && part.state === "waiting",
  );

export const SETUP_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

export type AssistantActivity = {
  isRunning: boolean;
  thinking: string;
  toolCalls: ToolCallPart[];
};

export function getAssistantActivity({ status, parts }: ChatMessage): AssistantActivity | null {
  const thinking = parts
    .flatMap((part) => (part.type === "reasoning" ? part.text.trim() || [] : []))
    .join("\n\n");
  const toolCalls = parts.filter((part) => part.type === "tool-call");
  // While the assistant waits for an answer, it does nothing.
  const isAsking = parts.some((part) => part.type === "question" && part.state === "waiting");
  const activity = { isRunning: status === "running" && !isAsking, thinking, toolCalls };
  return activity.isRunning || thinking || toolCalls.length > 0 ? activity : null;
}

export const TOOL_STATE_LABELS: Record<ToolCallPart["state"], string | null> = {
  waiting: "waiting for your approval",
  // The label says so itself.
  ready: null,
  running: null,
  finished: null,
  failed: "failed",
  denied: "declined",
  cancelled: "cancelled",
};

const parseSearch = Schema.decodeUnknownOption(Schema.Struct({ query: Schema.String }));

const splitCapitals = (name: string) => name.replaceAll(/([a-z0-9])([A-Z])/g, "$1_$2");

export function formatToolLabel({
  name,
  origin,
  input,
  state,
}: Pick<ToolCallPart, "name" | "origin" | "input" | "state">): string {
  const end = state === "ready" || state === "running" ? "…" : "";
  if (origin) {
    return `${origin.server}: ${toReadableName(splitCapitals(origin.tool))}${end}`;
  }
  const { doing, done } = getOwnToolLabel(name);
  const label = state === "finished" ? done : doing;
  const search = name === "web_search" ? parseSearch(input) : Option.none();
  return Option.match(search, {
    onNone: () => `${label}${end}`,
    onSome: ({ query }) => `${label} for “${query}”${end}`,
  });
}

export const chatsQuery = defineQuery(() => ({
  load: request(chatsApi, "GET"),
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

export const chatQuery = defineQuery((chatId: string) => ({
  load: request(chatApi, "GET", { params: { chatId } }),
  staleAfter: 0,
  live: {
    isNeeded: isRunning,
    follow: (change) =>
      requestEvents(chatEventsApi, { chatId }, chatStreamEventSchema, (event) =>
        change((chat) => applyStreamEvent(chat, event)),
      ),
  },
  saved: { name: "chat", schema: chatApi.endpoints.GET.data },
}));

export const reloadChat = (chatId: string) => reload(chatQuery(chatId));

/** Not in the chat itself, which does not load again while it follows its own answer. */
export const chatTasksQuery = defineQuery((chatId: string) => ({
  load: request(chatTasksApi, "GET", { params: { chatId } }),
}));

/** Only for the phone app. A browser loads images itself. */
export const chatImageQuery = defineQuery((chatId: string, imageId: string) => ({
  load: requestDataUrl(chatImageApi, { chatId, imageId }).pipe(allowTime("1 minute")),
  staleAfter: Duration.infinity,
}));

export const sendMessage = Effect.fnUntraced(function* ({
  chatId,
  message,
  modelChoice,
}: {
  chatId: string | undefined;
  message: UserMessageInput;
  /** Only for a new chat, instead of the one in the settings. */
  modelChoice?: ModelChoice | undefined;
}) {
  const send =
    chatId === undefined
      ? request(chatsApi, "POST", { body: { ...message, ...(modelChoice && { modelChoice }) } })
      : request(chatMessagesApi, "POST", { params: { chatId }, body: message });
  // Photos take a while on a mobile network.
  const chat = yield* message.images.length > 0 ? allowTime("2 minutes")(send) : send;
  yield* show(chatQuery(chat.id), chat);
  yield* invalidate(chatsQuery());
  return chat;
});

export const changeChatModel = ({ chatId, model }: { chatId: string; model: string }) =>
  optimistic(
    chatQuery(chatId),
    (chat) => ({ ...chat, model }),
    request(chatApi, "PATCH", { params: { chatId }, body: { model } }),
  );

export const deleteChat = Effect.fnUntraced(function* (chatId: string) {
  yield* request(chatApi, "DELETE", { params: { chatId } });
  yield* forget(chatQuery(chatId));
  yield* update(chatsQuery(), (chats) =>
    chats.filter(({ id, task }) => id !== chatId && task?.parentId !== chatId),
  );
  yield* invalidate(chatsQuery());
});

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

export const answerQuestion = ({
  reply,
  ...params
}: {
  chatId: string;
  questionId: string;
  reply: QuestionReply;
}) => request(chatQuestionApi, "POST", { params, body: reply });
