import { Stack } from "expo-router";

export default function AppsLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Apps" }} />
    </Stack>
  );
}
