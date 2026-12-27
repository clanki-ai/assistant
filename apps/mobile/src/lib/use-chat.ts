import { useEffect, useEffectEvent, useState } from "react";

import {
  chatQuery,
  reloadChat,
  reloadThread,
  sendMessage,
  stopChat,
} from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import type { Chat, UserMessageInput } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type SentMessage = {
  message: UserMessageInput;
  /** Infinite when the chat was not loaded, or an older message would count as this one. 0 for the first. */
  after: number;
};

/** The server can have a message although its answer got lost. */
function hasArrived(chat: Chat, { message, after }: SentMessage): boolean {
  return chat.messages.some(
    ({ id, role, parts }) =>
      id > after &&
      role === "user" &&
      parts.map((part) => (part.type === "text" ? part.text : "")).join("") === message.text &&
      parts.filter(({ type }) => type === "image").length === message.images.length,
  );
}

export function useChat(
  chatId: string | null,
  onSent: (message: UserMessageInput) => void,
  onFailed: (text: string) => void,
) {
  const { data: chat, error } = useScreenQuery(chatId === null ? null : chatQuery(chatId));
  const reload = useMutation(reloadChat);
  const reloadHome = useMutation(reloadThread);
  const send = useMutation(sendMessage);
  const stop = useMutation(stopChat);
  const [sent, setSent] = useState<SentMessage | null>(null);

  const load = () => {
    if (chatId === null) {
      // The first message can have made the thread although the answer got lost.
      reloadHome.run();
    } else {
      reload.run(chatId);
    }
  };

  const isSentAnyway =
    send.error !== null && chat !== undefined && sent !== null && hasArrived(chat, sent);
  const onSentAnyway = useEffectEvent(() => {
    if (chat && sent) {
      send.reset();
      onSent(sent.message);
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
    send: (message: UserMessageInput, modelChoice?: ModelChoice) => {
      setSent({ message, after: chat?.messages.at(-1)?.id ?? (chatId === null ? 0 : Infinity) });
      send.run(
        { chatId: chatId ?? undefined, message, modelChoice },
        {
          onSuccess: () => onSent(message),
          onError: () => {
            onFailed(message.text);
            load();
          },
        },
      );
    },
    isSending: send.isPending,
    sendError: isSentAnyway ? null : send.error,
    stop,
  };
}
