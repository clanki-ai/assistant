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

/** One chat, which follows the answer while one is being written. Null for a new chat. */
export function useChat(chatId: string | null) {
  const session = useConnection();
  const isOnScreen = useIsOnScreen();
  const endSession = useSessionEnd();
  const onSessionEnd = useEffectEvent(endSession);
  /** Null until it loaded once. */
  const [chat, setChat] = useState<Chat | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const loop = useRef<Loop | null>(null);
  const load = () => loop.current?.restart();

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

  const send = useMutation({
    mutationFn: (text: string) => sendMessage(session, chatId, text),
    onSuccess: setChat,
    onError: (failure) => endSession(failure),
    // Also after an error: the message can have arrived although the answer of the server did not.
    onSettled: load,
  });
  const stop = useMutation({
    mutationFn: async () => {
      if (chatId !== null) {
        await stopChat(session, chatId);
      }
    },
    onError: (failure) => endSession(failure),
  });

  return { chat, error, load, send, stop };
}
