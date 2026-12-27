import { Stack } from "expo-router";

/** Puts the list behind an app that a chat opens, so that the owner can go back to it. */
export const unstable_settings = { anchor: "index" };

export default function AppsLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Apps" }} />
    </Stack>
  );
}
