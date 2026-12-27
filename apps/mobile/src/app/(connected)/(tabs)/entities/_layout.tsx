import { Stack } from "expo-router";

export default function EntitiesLayout() {
  return (
    <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
      <Stack.Screen name="index" options={{ title: "Entities" }} />
    </Stack>
  );
}
