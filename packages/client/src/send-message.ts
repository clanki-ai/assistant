import { useEffect, useEffectEvent, useState } from "react";

import type { Chat, UserMessageInput } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";

import { getLastId, hasArrived, sendMessage, type SentMessage } from "./data/chats.ts";
import type { ClientError } from "./errors.ts";
import { useMutation } from "./react.ts";

type SendOptions = {
  /** Only for the first message, instead of the one in the settings. */
  modelChoice?: ModelChoice | undefined;
  /** Can come after `onFailed`, when the chat could only be loaded later. */
  onSent: () => void;
  onFailed?: () => void;
};

type Sending = {
  send: (message: UserMessageInput, options: SendOptions) => void;
  isSending: boolean;
  error: ClientError | null;
};

export function useSendMessage({
  chatId,
  chat,
}: {
  /** Undefined before the first message, which makes the thread. */
  chatId: string | undefined;
  chat: Chat | undefined;
}): Sending {
  const sending = useMutation(sendMessage);
  const [sent, setSent] = useState<(SentMessage & Pick<SendOptions, "onSent">) | null>(null);

  const isSentAnyway =
    sending.error !== null && chat !== undefined && sent !== null && hasArrived(chat, sent);
  const onSentAnyway = useEffectEvent(() => {
    sending.reset();
    sent?.onSent();
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the server tells it later, with the chat
  useEffect(() => {
    if (isSentAnyway) {
      onSentAnyway();
    }
  }, [isSentAnyway]);

  return {
    send: (message, { modelChoice, onSent, onFailed }) => {
      setSent({ message, after: getLastId(chatId, chat), onSent });
      sending.run(
        { chatId, message, modelChoice },
        { onSuccess: onSent, onError: () => onFailed?.() },
      );
    },
    isSending: sending.isPending,
    error: isSentAnyway ? null : sending.error,
  };
}
