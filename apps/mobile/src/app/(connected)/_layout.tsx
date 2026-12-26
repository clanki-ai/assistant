import { Stack } from "expo-router";

import { ConnectionContext } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import { useSession } from "#/lib/use-session.ts";

export default function ConnectedLayout() {
  const { session } = useSession();
  const colors = useColors();
  if (!session) {
    return null;
  }
  return (
    <ConnectionContext value={session}>
      <Stack>
        <Stack.Screen name="(tabs)" options={{ title: "Chats", headerShown: false }} />
        <Stack.Screen
          name="chats/[chatId]"
          options={{
            title: "",
            // iOS blurs what is under a bar, but at the wrong end of a list that is upside down.
            scrollEdgeEffects: { top: "hidden", bottom: "hidden", left: "hidden", right: "hidden" },
            headerStyle: { backgroundColor: colors.background },
          }}
        />
        <Stack.Screen name="settings" options={{ title: "Settings", presentation: "modal" }} />
      </Stack>
    </ConnectionContext>
  );
}
