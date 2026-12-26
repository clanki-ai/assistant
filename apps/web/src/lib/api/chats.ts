import { queryOptions } from "@tanstack/react-query";

import { apiRequest } from "#/lib/api/client.ts";
import { buildPath } from "@clanki/contracts/api/contract";
import {
  chatApi,
  chatEventsApi,
  chatImageApi,
  chatMessagesApi,
  chatsApi,
  chatStopApi,
  toolCallApi,
} from "@clanki/contracts/api/endpoints";
import { findRunningMessage } from "@clanki/contracts/chats/turn-events";
import type { Chat, UserMessageInput } from "@clanki/contracts/chats/types";

export const chatEventsPath = (chatId: string) => buildPath(chatEventsApi.path, { chatId });
export const chatImagePath = (chatId: string, imageId: string) =>
  buildPath(chatImageApi.path, { chatId, imageId });

const isRunning = (chat: Chat | undefined) =>
  chat !== undefined && findRunningMessage(chat) !== undefined;

export const chatsQueryOptions = queryOptions({
  queryKey: ["chats"],
  queryFn: () => apiRequest(chatsApi, "GET"),
  // Only the open chat has a stream of events.
  refetchInterval: ({ state }) =>
    state.data?.some(({ activity }) => activity !== "idle") ? 3_000 : false,
});

export const chatQueryOptions = (chatId: string) =>
  queryOptions({
    queryKey: ["chat", chatId],
    queryFn: () => apiRequest(chatApi, "GET", { params: { chatId } }),
    // While an answer runs, its events are newer than any other response.
    staleTime: ({ state }) => (isRunning(state.data) ? Infinity : 0),
    retry: false,
  });

export const createChat = (message: UserMessageInput) =>
  apiRequest(chatsApi, "POST", { body: message });

export const sendMessage = (chatId: string, message: UserMessageInput) =>
  apiRequest(chatMessagesApi, "POST", { params: { chatId }, body: message });

export const stopChat = (chatId: string) => apiRequest(chatStopApi, "POST", { params: { chatId } });

export const deleteChat = (chatId: string) => apiRequest(chatApi, "DELETE", { params: { chatId } });

export const decideToolCall = (chatId: string, callId: string, approved: boolean) =>
  apiRequest(toolCallApi, "POST", { params: { chatId, callId }, body: { approved } });
