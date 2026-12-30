import type { Chat } from "@clanki/contracts/chats/types";

import { loadOlderMessages } from "./data/chats.ts";
import type { ClientError } from "./errors.ts";
import { useMutation } from "./react.ts";

type OlderMessages = {
  isLoading: boolean;
  error: ClientError | null;
  /** For when the user comes near the first message. Does nothing after a failure. */
  loadMore: () => void;
  retry: () => void;
};

export function useOlderMessages(chat: Chat | undefined): OlderMessages {
  const { run, isPending, error } = useMutation(loadOlderMessages);
  const load = () => {
    if (chat?.hasOlder && !isPending) {
      run(chat.id);
    }
  };
  return {
    isLoading: isPending,
    error,
    loadMore: () => {
      if (error === null) {
        load();
      }
    },
    retry: load,
  };
}
