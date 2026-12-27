import { Stack } from "expo-router";

import { CHAT_HEADER } from "#/lib/chat-header.ts";
import { ConnectionContext, useSession } from "#/lib/connection.ts";
import { useNotifications } from "#/lib/notifications.ts";

function Notifications() {
  useNotifications();
  return null;
}

export default function ConnectedLayout() {
  const session = useSession();
  if (!session) {
    return null;
  }
  return (
    <ConnectionContext value={session}>
      <Notifications />
      <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
        <Stack.Screen name="(tabs)" options={{ title: "Chat", headerShown: false }} />
        <Stack.Screen name="chats/[chatId]" options={{ title: "", ...CHAT_HEADER }} />
        <Stack.Screen name="settings/index" options={{ title: "Settings" }} />
        <Stack.Screen name="settings/providers" options={{ title: "AI" }} />
        <Stack.Screen name="settings/notes" options={{ title: "Notes" }} />
        <Stack.Screen name="settings/notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="settings/devices" options={{ title: "Devices with access" }} />
        <Stack.Screen name="settings/about" options={{ title: "About" }} />
        <Stack.Screen name="settings/licenses/index" options={{ title: "Licenses" }} />
        <Stack.Screen name="settings/licenses/notice" options={{ title: "" }} />
      </Stack>
    </ConnectionContext>
  );
}
