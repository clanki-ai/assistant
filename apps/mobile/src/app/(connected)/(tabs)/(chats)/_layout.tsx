import { Stack } from "expo-router";

import { CHAT_HEADER } from "#/lib/chat-header.ts";

export default function ChatsLayout() {
  return (
    <Stack screenOptions={CHAT_HEADER}>
      <Stack.Screen name="index" options={{ title: "Chat" }} />
    </Stack>
  );
}
