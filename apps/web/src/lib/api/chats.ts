import { queryOptions } from "@tanstack/react-query";
import { z } from "zod";

import { apiRequest } from "#/lib/api/client.ts";
import { findRunningMessage } from "@clanki/contracts/chats/turn-events";
import {
  type Chat,
  chatSchema,
  chatSummarySchema,
  type UserMessageInput,
} from "@clanki/contracts/chats/types";

const PATH = "/api/chats";
const nothing = z.unknown();
const post = (body: unknown = {}) => ({ method: "POST", body: JSON.stringify(body) });

export const chatPath = (chatId: string) => `${PATH}/${chatId}`;

const isRunning = (chat: Chat | undefined) =>
  chat !== undefined && findRunningMessage(chat) !== undefined;

export const chatsQueryOptions = queryOptions({
  queryKey: ["chats"],
  queryFn: () => apiRequest(PATH, z.array(chatSummarySchema)),
  // Only the open chat has a stream of events.
  refetchInterval: ({ state }) =>
    state.data?.some(({ activity }) => activity !== "idle") ? 3_000 : false,
});

export const chatQueryOptions = (chatId: string) =>
  queryOptions({
    queryKey: ["chat", chatId],
    queryFn: () => apiRequest(chatPath(chatId), chatSchema),
    // While an answer runs, its events are newer than any other response.
    staleTime: ({ state }) => (isRunning(state.data) ? Infinity : 0),
    retry: false,
  });

export const createChat = (message: UserMessageInput) =>
  apiRequest(PATH, chatSchema, post(message));

export const sendMessage = (chatId: string, message: UserMessageInput) =>
  apiRequest(`${chatPath(chatId)}/messages`, chatSchema, post(message));

export const stopChat = (chatId: string) => apiRequest(`${chatPath(chatId)}/stop`, nothing, post());

export const deleteChat = (chatId: string) =>
  apiRequest(chatPath(chatId), nothing, { method: "DELETE" });

export const decideToolCall = (chatId: string, callId: string, approved: boolean) =>
  apiRequest(
    `${chatPath(chatId)}/tool-calls/${encodeURIComponent(callId)}`,
    nothing,
    post({ approved }),
  );
