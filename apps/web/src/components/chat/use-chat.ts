import { type QueryClient, skipToken, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

import { chatEventsPath, chatQueryOptions, chatsQueryOptions } from "#/lib/api/chats.ts";
import { sessionQueryOptions } from "#/lib/session-client.ts";
import { applyTurnEvent, findRunningMessage } from "@clanki/contracts/chats/turn-events";
import {
  type Chat,
  type ChatStreamEvent,
  chatStreamEventSchema,
} from "@clanki/contracts/chats/types";
import { parseUnknown } from "@clanki/contracts/parse";

/** Puts the newest state of a chat in place, whatever other requests are still under way. */
export async function showChat(queryClient: QueryClient, chat: Chat) {
  const { queryKey } = chatQueryOptions(chat.id);
  await queryClient.cancelQueries({ queryKey });
  queryClient.setQueryData(queryKey, chat);
  await queryClient.invalidateQueries({ queryKey: chatsQueryOptions.queryKey });
}

function applyStreamEvent(chat: Chat | undefined, event: ChatStreamEvent): Chat | undefined {
  if (event.type === "chat") {
    return event.chat;
  }
  return chat
    ? {
        ...chat,
        messages: chat.messages.map((message) =>
          message.status === "running" ? applyTurnEvent(message, event) : message,
        ),
      }
    : undefined;
}

/** A saved chat, which follows the answer while one is being written. */
export function useChat(chatId: string | undefined) {
  const queryClient = useQueryClient();
  const options = chatQueryOptions(chatId ?? "");
  const { data: chat, error } = useQuery(chatId ? options : { ...options, queryFn: skipToken });
  const isRunning = chat !== undefined && findRunningMessage(chat) !== undefined;

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- follows the answer through an event source
  useEffect(() => {
    if (!chatId || !isRunning) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the other path returns a function
      return undefined;
    }
    const { queryKey } = chatQueryOptions(chatId);
    // Connects again by itself, and starts with the whole chat each time.
    const events = new EventSource(chatEventsPath(chatId));
    events.addEventListener("message", ({ data }) => {
      const event = parseUnknown(
        chatStreamEventSchema,
        JSON.parse(String(data)),
        "Unexpected event of a chat",
      );
      const next = queryClient.setQueryData(queryKey, (current: Chat | undefined) =>
        applyStreamEvent(current, event),
      );
      if (!next || !findRunningMessage(next)) {
        events.close();
        void queryClient.invalidateQueries({ queryKey: chatsQueryOptions.queryKey });
      }
    });
    events.addEventListener("error", () => {
      if (events.readyState === EventSource.CLOSED) {
        void queryClient.invalidateQueries({ queryKey });
        // The reason can be that this device was removed.
        void queryClient.invalidateQueries({ queryKey: sessionQueryOptions.queryKey });
      }
    });
    return () => events.close();
  }, [chatId, isRunning, queryClient]);

  return { chat, error, isRunning };
}
