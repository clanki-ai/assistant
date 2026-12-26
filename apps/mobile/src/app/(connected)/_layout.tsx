import { Stack } from "expo-router";

import { ConnectionContext, useSession } from "#/lib/connection.ts";
import { useNotifications } from "#/lib/notifications.ts";
import { useColors } from "#/lib/theme.ts";

function Notifications() {
  useNotifications();
  return null;
}

export default function ConnectedLayout() {
  const session = useSession();
  const colors = useColors();
  if (!session) {
    return null;
  }
  return (
    <ConnectionContext value={session}>
      <Notifications />
      <Stack>
        <Stack.Screen name="(tabs)" options={{ title: "Chats", headerShown: false }} />
        <Stack.Screen
          name="chats/[chatId]"
          options={{
            title: "",
            // iOS blurs the wrong end of a list that is upside down.
            scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" },
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <Stack.Screen name="settings" options={{ title: "Settings", presentation: "modal" }} />
      </Stack>
    </ConnectionContext>
  );
}
