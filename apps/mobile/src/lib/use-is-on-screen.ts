import { useIsFocused } from "expo-router";
import { useSyncExternalStore } from "react";
import { AppState } from "react-native";

function subscribe(onChange: () => void) {
  const subscription = AppState.addEventListener("change", onChange);
  return () => subscription.remove();
}

/** iOS ends the connections of an app in the background without telling it. */
export function useIsOnScreen(): boolean {
  const isInBackground = useSyncExternalStore(
    subscribe,
    () => AppState.currentState === "background",
  );
  return useIsFocused() && !isInBackground;
}
