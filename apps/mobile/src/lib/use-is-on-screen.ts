import { useIsFocused } from "expo-router";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(onChange: () => void) {
  const subscription = AppState.addEventListener("change", onChange);
  return () => subscription.remove();
}

/**
 * Whether the user can see this screen. iOS ends the connections of an app that is in the
 * background without telling it, so nothing may count on them there.
 */
export function useIsOnScreen(): boolean {
  const isInBackground = useSyncExternalStore(
    subscribe,
    () => AppState.currentState === "background",
  );
  return useIsFocused() && !isInBackground;
}
