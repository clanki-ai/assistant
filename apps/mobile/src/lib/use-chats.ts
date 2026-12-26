import { useEffect, useEffectEvent, useRef, useState } from "react";

import { loadChats } from "#/lib/api/chats.ts";
import { toError } from "#/lib/api/client.ts";
import { useConnection } from "#/lib/connection.ts";
import { type Loop, repeat } from "#/lib/repeat.ts";
import { useIsOnScreen } from "#/lib/use-is-on-screen.ts";
import { useSessionEnd } from "#/lib/use-session-end.ts";
import type { ChatSummary } from "@clanki/contracts/chats/types";

/** Only an open chat has a stream of events. */
const ACTIVE_MS = 3_000;
const RETRY_MS = 10_000;

/** The chats, loaded each time that the list comes into view. */
export function useChats() {
  const session = useConnection();
  const isOnScreen = useIsOnScreen();
  const onSessionEnd = useEffectEvent(useSessionEnd());
  /** Null until they loaded once. */
  const [chats, setChats] = useState<readonly ChatSummary[] | null>(null);
  const [error, setError] = useState<Error | null>(null);
  const loop = useRef<Loop | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- loads from the server
  useEffect(() => {
    if (!isOnScreen) {
      // oxlint-disable-next-line unicorn/no-useless-undefined -- the other path returns a function
      return undefined;
    }
    const loading = repeat(async (signal) => {
      const [next, failure] = await loadChats(session).then(
        (loaded) => [loaded, null] as const,
        (error_: unknown) => [null, toError(error_)] as const,
      );
      setIsRefreshing(false);
      if (signal.aborted) {
        return null;
      }
      setError(failure);
      if (!next) {
        onSessionEnd(failure);
        return RETRY_MS;
      }
      setChats(next);
      return next.some(({ activity }) => activity !== "idle") ? ACTIVE_MS : null;
    });
    loop.current = loading;
    return () => {
      loading.stop();
      loop.current = null;
    };
  }, [isOnScreen, session]);

  return {
    chats,
    error,
    /** Only when the user asked for it. */
    isRefreshing,
    refresh: () => {
      setIsRefreshing(true);
      loop.current?.restart();
    },
  };
}
