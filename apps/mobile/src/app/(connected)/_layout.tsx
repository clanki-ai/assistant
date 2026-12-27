import { Stack } from "expo-router";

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
        <Stack.Screen name="(tabs)" options={{ title: "Chats", headerShown: false }} />
        <Stack.Screen
          name="chats/[chatId]"
          options={{
            title: "",
            headerTransparent: true,
            // iOS blurs the wrong end of a list that is upside down, so the screen has its own fade.
            scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" },
          }}
        />
        <Stack.Screen name="settings/index" options={{ title: "Settings" }} />
        <Stack.Screen name="settings/providers" options={{ title: "Providers" }} />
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
