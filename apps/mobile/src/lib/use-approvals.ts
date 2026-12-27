import { useEffect, useState } from "react";

import { decideToolCall } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import type { Chat } from "@clanki/contracts/chats/types";

/** Longer than a double tap. */
const SETTLE_MS = 1_000;

function useIsSettled(value: string): boolean {
  const [settled, setSettled] = useState<string | null>(null);
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- waits for the time to pass
  useEffect(() => {
    const timeout = setTimeout(() => setSettled(value), SETTLE_MS);
    return () => clearTimeout(timeout);
  }, [value]);
  return settled === value;
}

export type Approvals = {
  decide: (callId: string, approved: boolean) => void;
  canDecide: boolean;
  failure: { callId: string; error: Error } | null;
};

/** The next card moves to the place of one that goes away, so a second tap must not decide on it. */
export function useApprovals(chat: Chat | undefined, reload: () => void): Approvals {
  const waiting = (chat?.messages ?? [])
    .flatMap(({ parts }) => parts)
    .flatMap((part) => (part.type === "tool-call" && part.state === "waiting" ? part.id : []));
  const isSettled = useIsSettled(waiting.join(","));
  const decision = useMutation(decideToolCall);
  const [decided, setDecided] = useState<string | null>(null);
  const { error } = decision;
  // Until the chat hears that the call moved on.
  const isDeciding =
    decision.isPending || (decision.isSuccess && decided !== null && waiting.includes(decided));

  return {
    decide: (callId, approved) => {
      if (chat) {
        setDecided(callId);
        // The call can have moved on already.
        decision.run({ chatId: chat.id, callId, approved }, { onError: reload });
      }
    },
    canDecide: isSettled && !isDeciding,
    failure: decided !== null && error ? { callId: decided, error } : null,
  };
}
