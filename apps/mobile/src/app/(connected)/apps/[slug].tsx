import { useLocalSearchParams } from "expo-router";

import { AppPage } from "#/components/app-page.tsx";

export default function AppScreen() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return <AppPage slug={slug} />;
}
