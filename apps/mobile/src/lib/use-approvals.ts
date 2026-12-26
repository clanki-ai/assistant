import { useMutation } from "@tanstack/react-query";
import { useEffect, useState } from "react";

import { decideToolCall } from "#/lib/api/chats.ts";
import { useConnection } from "#/lib/connection.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";
import type { Chat } from "@clanki/contracts/chats/types";

/** Longer than the time between the taps of a double tap. */
const SETTLE_MS = 1_000;

/** Whether the value has stayed the same for a moment. */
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
  /** Of the last decision, when it did not arrive. */
  failure: { callId: string; error: Error } | null;
};

/**
 * The decisions for the calls of a chat, one at a time. When a card goes away, the next one moves to
 * its place, so nothing can be decided until the cards have stayed the same for a moment.
 */
export function useApprovals(
  chatId: string | null,
  chat: Chat | null,
  reload: () => void,
): Approvals {
  const session = useConnection();
  const endSession = useSessionEnd();
  const waiting = (chat?.messages ?? [])
    .flatMap(({ parts }) => parts)
    .flatMap((part) => (part.type === "tool-call" && part.state === "waiting" ? part.id : []));
  const isSettled = useIsSettled(waiting.join(","));
  const decision = useMutation({
    mutationFn: async ({ callId, approved }: { callId: string; approved: boolean }) => {
      if (chatId !== null) {
        await decideToolCall(session, chatId, callId, approved);
      }
    },
    onError: (error) => {
      endSession(error);
      // The call can have moved on already.
      reload();
    },
  });
  const { variables, error } = decision;
  // Also when it is sent, until the chat hears that the call moved on.
  const isDeciding =
    decision.isPending || (decision.isSuccess && waiting.includes(decision.variables.callId));

  return {
    decide: (callId, approved) => decision.mutate({ callId, approved }),
    canDecide: isSettled && !isDeciding,
    failure: variables && error ? { callId: variables.callId, error } : null,
  };
}
