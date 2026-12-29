import { useRouter } from "expo-router";
import { clearSharedPayloads, getSharedPayloads, type SharePayload } from "expo-sharing";
import { useEffect, useEffectEvent } from "react";
import { AppState } from "react-native";

export type SharedItems = { text: string; imageUris: string[] };

const readItems = (payloads: SharePayload[]): SharedItems => ({
  text: payloads
    .filter(({ shareType }) => shareType === "text" || shareType === "url")
    .map(({ value }) => value)
    .join("\n"),
  imageUris: payloads.filter(({ shareType }) => shareType === "image").map(({ value }) => value),
});

/** The app can become active again while it still reads the photos. */
let isTaking = false;

/**
 * Opens the chat with what the owner shared from another app. The share extension leaves it for the
 * app and opens it, so it is there when the app starts or becomes active. What was shared before the
 * phone was connected waits.
 */
export function useSharedItems(onShared: ((items: SharedItems) => Promise<void>) | null): void {
  const router = useRouter();
  const take = useEffectEvent(async () => {
    if (onShared === null || isTaking) {
      return;
    }
    const payloads = getSharedPayloads();
    if (payloads.length === 0) {
      return;
    }
    isTaking = true;
    router.dismissTo("/");
    await onShared(readItems(payloads));
    // Also deletes the photos.
    clearSharedPayloads();
    isTaking = false;
  });
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- another app shares it, outside of React
  useEffect(() => {
    void take();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void take();
      }
    });
    return () => subscription.remove();
  }, []);
}
