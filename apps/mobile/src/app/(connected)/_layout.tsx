import { Stack } from "expo-router";

import { useOlderSide } from "@clanki/client/react";
import { SidebarLayout } from "#/components/sidebar.tsx";
import { UpdateNotice } from "#/components/update-notice.tsx";
import { CHAT_HEADER } from "#/lib/chat-header.ts";
import { ConnectionContext, useSession } from "#/lib/connection.ts";
import { useAppsWidget } from "#/lib/apps-widget.ts";
import { useNotifications } from "#/lib/notifications.ts";

/** Puts the chat behind an app that opens from the Home Screen, so that the owner can go back. */
export const unstable_settings = { anchor: "index" };

function Notifications() {
  useNotifications();
  return null;
}

function AppsWidget() {
  useAppsWidget();
  return null;
}

export default function ConnectedLayout() {
  const session = useSession();
  const olderSide = useOlderSide();
  if (!session) {
    return null;
  }
  if (olderSide) {
    return <UpdateNotice older={olderSide} />;
  }
  return (
    <ConnectionContext value={session}>
      <Notifications />
      <AppsWidget />
      <SidebarLayout>
        <Stack screenOptions={{ headerBackButtonDisplayMode: "minimal" }}>
          <Stack.Screen name="index" options={{ title: "Chat", ...CHAT_HEADER }} />
          <Stack.Screen name="chats/[chatId]" options={{ title: "", ...CHAT_HEADER }} />
          <Stack.Screen name="entities/index" options={{ title: "Data" }} />
          <Stack.Screen name="automations/index" options={{ title: "Automations" }} />
          <Stack.Screen name="automations/[id]/runs" options={{ title: "Recent runs" }} />
          <Stack.Screen
            name="open-app/[slug]"
            options={{ title: "", headerShown: false }}
            // Or the owner would go back through each app that they opened from the Home Screen.
            dangerouslySingular={() => "open-app"}
          />
          <Stack.Screen name="settings/index" options={{ title: "Settings" }} />
          <Stack.Screen name="settings/providers" options={{ title: "AI" }} />
          <Stack.Screen name="settings/notes" options={{ title: "Notes" }} />
          <Stack.Screen name="settings/notifications" options={{ title: "Notifications" }} />
          <Stack.Screen name="settings/devices" options={{ title: "Devices with access" }} />
          <Stack.Screen name="settings/about" options={{ title: "About" }} />
          <Stack.Screen name="settings/licenses/index" options={{ title: "Licenses" }} />
          <Stack.Screen name="settings/licenses/notice" options={{ title: "" }} />
        </Stack>
      </SidebarLayout>
    </ConnectionContext>
  );
}
