import { useEffect, useEffectEvent, useState } from "react";

import { chatQuery, reloadChat, sendMessage, stopChat } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import type { Chat } from "@clanki/contracts/chats/types";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type SentMessage = {
  text: string;
  /** The last message that the chat had before. Infinite when that is not known. */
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

/**
 * One chat, which follows the answer while one is being written. Null for a new chat. Calls
 * `onSent` once the server has a message.
 */
export function useChat(chatId: string | null, onSent: (text: string, chatId: string) => void) {
  const { data: chat, error } = useScreenQuery(chatId === null ? null : chatQuery(chatId));
  const reload = useMutation(reloadChat);
  const send = useMutation(sendMessage);
  const stop = useMutation(stopChat);
  const [sent, setSent] = useState<SentMessage | null>(null);

  const load = () => {
    if (chatId !== null) {
      reload.run(chatId);
    }
  };

  const isSentAnyway =
    send.error !== null && chat !== undefined && sent !== null && hasArrived(chat, sent);
  const onSentAnyway = useEffectEvent(() => {
    if (chat && sent) {
      send.reset();
      onSent(sent.text, chat.id);
    }
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the server tells it later, with the chat
  useEffect(() => {
    if (isSentAnyway) {
      onSentAnyway();
    }
  }, [isSentAnyway]);

  return {
    chat,
    error,
    load,
    isLoading: reload.isPending,
    send: (text: string) => {
      setSent({ text, after: chat?.messages.at(-1)?.id ?? Infinity });
      send.run(
        { chatId: chatId ?? undefined, message: { text, images: [] } },
        // After an error, to see whether the message arrived.
        { onSuccess: (next) => onSent(text, next.id), onError: load },
      );
    },
    isSending: send.isPending,
    sendError: isSentAnyway ? null : send.error,
    stop,
  };
}
