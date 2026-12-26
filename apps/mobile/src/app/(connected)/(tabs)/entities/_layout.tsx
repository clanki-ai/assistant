import { Stack } from "expo-router";

export default function EntitiesLayout() {
  return (
    <Stack>
      <Stack.Screen name="index" options={{ title: "Entities" }} />
    </Stack>
  );
}
