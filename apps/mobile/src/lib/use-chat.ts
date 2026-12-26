import { useMutation } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState } from "react";

import { followChat, loadChat, sendMessage, stopChat } from "#/lib/api/chats.ts";
import { toError } from "#/lib/api/client.ts";
import { useConnection } from "#/lib/connection.ts";
import { type Loop, repeat } from "#/lib/repeat.ts";
import type { Session } from "#/lib/session.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";
import { applyTurnEvent, findRunningMessage } from "@clanki/contracts/chats/turn-events";
import type { Chat, ChatStreamEvent } from "@clanki/contracts/chats/types";

const RETRY_MS = 3_000;

function applyEvent(chat: Chat, event: ChatStreamEvent): Chat {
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

type SentMessage = {
  text: string;
  /** The last message that the chat had before. */
  after: number;
};

/** The server can have a message although its answer got lost. */
function hasArrived(chat: Chat, { text, after }: SentMessage): boolean {
  return chat.messages.some(
    ({ id, role, parts }) =>
      id > after &&
      role === "user" &&
      parts.some((part) => part.type === "text" && part.text === text),
  );
}

/** Gives the chat as it is now and, while an answer is being written, after each change. */
async function followToEnd(
  session: Session,
  chatId: string,
  signal: AbortSignal,
  onChat: (chat: Chat) => void,
) {
  let chat = await loadChat(session, chatId, signal);
  onChat(chat);
  if (signal.aborted || !findRunningMessage(chat)) {
    return;
  }
  for await (const event of followChat(session, chatId, signal)) {
    chat = applyEvent(chat, event);
    onChat(chat);
  }
  if (findRunningMessage(chat)) {
    throw new Error("The connection ended during the answer.");
  }
}

/**
 * One chat, which follows the answer while one is being written. Null for a new chat. Calls
 * `onSent` once the server has a message.
 */
export function useChat(chatId: string | null, onSent: (text: string, chatId: string) => void) {
  const session = useConnection();
  const isOnScreen = useIsOnScreen();
  const endSession = useSessionEnd();
  const onSessionEnd = useEffectEvent(endSession);
  /** Null until it loaded once. */
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const loop = useRef<Loop | null>(null);
  const load = () => loop.current?.restart();

  const send = useMutation({
    mutationFn: ({ text }: SentMessage) => sendMessage(session, chatId, text),
    onSuccess: (next, { text }) => {
      setChat(next);
      onSent(text, next.id);
    },
    onError: (failure) => endSession(failure),
    // Also after an error, to see whether the message arrived.
    onSettled: load,
  });
  const onLoaded = useEffectEvent((next: Chat) => {
    if (send.isError && hasArrived(next, send.variables)) {
      send.reset();
      onSent(send.variables.text, next.id);
    }
  });

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- loads from the server, and follows the answer
  useEffect(() => {
    if (chatId === null || !isOnScreen) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the other path returns a function
      return undefined;
    }
    const loading = repeat(async (signal) => {
      const show = (next: Chat) => {
        if (!signal.aborted) {
          setChat(next);
          setError(null);
          onLoaded(next);
        }
      };
      try {
        await followToEnd(session, chatId, signal, show);
        return null;
      } catch (error_) {
        if (!signal.aborted) {
          setError(toError(error_));
          onSessionEnd(error_);
        }
        return RETRY_MS;
      }
    });
    loop.current = loading;
    return () => {
      loading.stop();
      loop.current = null;
    };
  }, [chatId, isOnScreen, session]);

  const stop = useMutation({
    mutationFn: async () => {
      if (chatId !== null) {
        await stopChat(session, chatId);
      }
    },
    onError: (failure) => endSession(failure),
  });

  return {
    chat,
    error,
    load,
    send: (text: string) => send.mutate({ text, after: chat?.messages.at(-1)?.id ?? 0 }),
    isSending: send.isPending,
    sendError: send.error,
    stop,
  };
}
