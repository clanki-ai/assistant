import { useLocalSearchParams, useNavigation } from "expo-router";
import { useEffect } from "react";
import { AppState } from "react-native";

import { AppPage } from "#/components/app-page.tsx";

/** An app that the owner opens from the Home Screen. */
export default function OpenAppScreen() {
  const { slug, fullScreen } = useLocalSearchParams<{ slug: string; fullScreen?: string }>();
  const { setParams } = useNavigation<{ setParams: (params: { fullScreen: undefined }) => void }>();

  // Who comes back with the icon of Clanki needs the way to its other screens. The widget opens a
  // link again, which fills the screen again.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- iOS tells when the owner leaves
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") {
        setParams({ fullScreen: undefined });
      }
    });
    return () => subscription.remove();
  }, [setParams]);

  return <AppPage slug={slug} isFullScreen={fullScreen !== undefined} />;
}
