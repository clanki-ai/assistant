import { addNotificationResponseReceivedListener } from "expo-notifications";
import { addEventListener as addLinkListener, clearInitialURL } from "expo-linking";
import {
  checkForUpdateAsync,
  fetchUpdateAsync,
  isEnabled,
  reloadAsync,
  useUpdates,
} from "expo-updates";
import { useEffect, useEffectEvent, useRef } from "react";
import { AppState, type AppStateStatus } from "react-native";

import { log } from "@clanki/contracts/log";

/** After this long, nobody expects to find the screen as they left it. */
const LONG_AWAY_MS = 10 * 60 * 1000;

const unfinished = new Set<symbol>();

/** Whether a restart would lose something that the user wrote or chose. */
export const hasUnfinishedInput = () => unfinished.size > 0;

/** Tells that a restart would lose input of this component. */
export function useUnfinishedInput(isUnfinished: boolean): void {
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- the update decides outside of React
  useEffect(() => {
    const input = Symbol("input");
    if (isUnfinished) {
      unfinished.add(input);
    }
    return () => {
      unfinished.delete(input);
    };
  }, [isUnfinished]);
}

/** Starts the update that was downloaded. */
export function restartToUpdate(): Promise<void> {
  // Otherwise the app would open the last link again, also one from days ago.
  clearInitialURL();
  return reloadAsync();
}

async function download() {
  if (!isEnabled) {
    return;
  }
  try {
    const { isAvailable, isRollBackToEmbedded } = await checkForUpdateAsync();
    if (isAvailable || isRollBackToEmbedded) {
      await fetchUpdateAsync();
    }
  } catch (error) {
    // Often there is no connection yet. The next time that the app opens, it tries again.
    log.warn("Could not get the update", error);
  }
}

/**
 * Expo only looks for an update when the app starts, and iOS can keep an app for days. So this also
 * looks each time that the user comes back, and starts the update once they were away for long.
 */
export function useAppUpdate(): void {
  const { isUpdatePending } = useUpdates();
  const leftAt = useRef<number | null>(null);
  const hasTarget = useRef(false);

  const follow = useEffectEvent((state: AppStateStatus) => {
    if (state === "background") {
      leftAt.current = Date.now();
      hasTarget.current = false;
    }
    // Without a time, something only covered the app, like the notifications of iOS.
    if (state !== "active" || leftAt.current === null) {
      return;
    }
    const wasLongAway = Date.now() - leftAt.current >= LONG_AWAY_MS;
    leftAt.current = null;
    if (isUpdatePending && wasLongAway && !hasTarget.current && !hasUnfinishedInput()) {
      restartToUpdate().catch((error: unknown) => log.error(error));
    } else {
      void download();
    }
  });

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- iOS tells it outside of React
  useEffect(() => {
    // A restart would forget the link or notification that the user opened the app with.
    const keepTarget = () => {
      hasTarget.current = true;
    };
    const subscriptions = [
      AppState.addEventListener("change", follow),
      addLinkListener("url", keepTarget),
      addNotificationResponseReceivedListener(keepTarget),
    ];
    return () => {
      for (const subscription of subscriptions) {
        subscription.remove();
      }
    };
  }, []);
}
