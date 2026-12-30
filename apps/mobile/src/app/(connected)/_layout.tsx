import { Stack } from "expo-router";

import { ClientContext } from "@clanki/client/react";
import { AppWebViewProvider } from "#/components/app-web-view.tsx";
import { SidebarLayout } from "#/components/sidebar.tsx";
import { CHAT_HEADER } from "#/lib/chat-header.ts";
import { ConnectionContext, useOpenConnection, useSpace } from "#/lib/connection.ts";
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

const LARGE_TITLE = { headerLargeTitleEnabled: true } as const;
const withBackButton = { headerBackButtonDisplayMode: "minimal" } as const;

export default function ConnectedLayout() {
  const connection = useOpenConnection();
  if (!connection) {
    return null;
  }
  return (
    // The key makes everything new after a switch, so that no screen keeps what it showed.
    <ConnectionContext key={connection.id} value={connection}>
      <ClientContext value={connection.client}>
        <AppsWidget />
        <Notifications />
        <AppWebViewProvider>
          <Screens />
        </AppWebViewProvider>
      </ClientContext>
    </ConnectionContext>
  );
}

const Screens = () => (useSpace() === null ? <OwnerScreens /> : <GuestScreens />);

const openApp = (
  <Stack.Screen
    name="open-app/[slug]"
    options={{ title: "", headerShown: false }}
    // Or the owner would go back through each app that they opened from the Home Screen.
    dangerouslySingular={() => "open-app"}
  />
);

const about = [
  <Stack.Screen key="about" name="settings/about" options={{ title: "About" }} />,
  <Stack.Screen key="licenses" name="settings/licenses/index" options={{ title: "Licenses" }} />,
  <Stack.Screen key="notice" name="settings/licenses/notice" options={{ title: "" }} />,
];

function OwnerScreens() {
  return (
    <SidebarLayout>
      <Stack screenOptions={withBackButton}>
        <Stack.Screen name="index" options={{ title: "Chat", ...CHAT_HEADER }} />
        <Stack.Screen name="chats/[chatId]" options={{ title: "", ...CHAT_HEADER }} />
        <Stack.Screen name="entities/index" options={{ title: "Data", ...LARGE_TITLE }} />
        <Stack.Screen name="entities/[entity]/index" options={LARGE_TITLE} />
        <Stack.Screen name="automations/index" options={{ title: "Automations", ...LARGE_TITLE }} />
        <Stack.Screen name="automations/[id]/runs" options={{ title: "Recent runs" }} />
        <Stack.Screen name="scheduled-tasks/[taskId]" options={{ title: "Starts later" }} />
        {openApp}
        <Stack.Screen name="settings/index" options={{ title: "Settings", ...LARGE_TITLE }} />
        <Stack.Screen name="settings/providers" options={{ title: "AI" }} />
        <Stack.Screen name="settings/services/index" options={{ title: "Connections" }} />
        <Stack.Screen name="settings/services/custom" options={{ title: "Custom server" }} />
        <Stack.Screen name="settings/services/synced/[type]" options={{ title: "" }} />
        <Stack.Screen name="settings/services/mcp/[id]" options={{ title: "" }} />
        <Stack.Screen name="settings/sharing/index" options={{ title: "Sharing" }} />
        <Stack.Screen name="settings/sharing/[spaceId]" options={{ title: "" }} />
        <Stack.Screen name="settings/notes" options={{ title: "Notes" }} />
        <Stack.Screen name="settings/notifications" options={{ title: "Notifications" }} />
        <Stack.Screen name="settings/devices" options={{ title: "Devices with access" }} />
        {about}
      </Stack>
    </SidebarLayout>
  );
}

/** To ask the server for what is on the other screens would end the session. */
function GuestScreens() {
  return (
    <Stack screenOptions={withBackButton}>
      <Stack.Screen name="index" options={{ title: "", ...LARGE_TITLE }} />
      {openApp}
      {about}
      <Stack.Protected guard={false}>
        <Stack.Screen name="chats/[chatId]" />
        <Stack.Screen name="entities/index" />
        <Stack.Screen name="automations/index" />
        <Stack.Screen name="automations/[id]/index" />
        <Stack.Screen name="automations/[id]/runs" />
        <Stack.Screen name="scheduled-tasks/[taskId]" />
        <Stack.Screen name="settings/index" />
        <Stack.Screen name="settings/providers" />
        <Stack.Screen name="settings/services/index" />
        <Stack.Screen name="settings/services/custom" />
        <Stack.Screen name="settings/services/synced/[type]" />
        <Stack.Screen name="settings/services/mcp/[id]" />
        <Stack.Screen name="settings/sharing/index" />
        <Stack.Screen name="settings/sharing/[spaceId]" />
        <Stack.Screen name="settings/notes" />
        <Stack.Screen name="settings/notifications" />
        <Stack.Screen name="settings/devices" />
      </Stack.Protected>
    </Stack>
  );
}
