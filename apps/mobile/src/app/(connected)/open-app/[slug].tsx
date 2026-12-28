import { useLocalSearchParams } from "expo-router";

import { AppPage } from "#/components/app-page.tsx";

/** An app that the owner opens from the Home Screen. */
export default function OpenAppScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <AppPage slug={slug} isFullScreen />;
}
