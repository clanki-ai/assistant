import { Stack } from "expo-router";

export default function AutomationsLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Automations" }} />
      <Stack.Screen name="[id]/runs" options={{ title: "Recent runs" }} />
    </Stack>
  );
}
