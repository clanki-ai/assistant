import { Stack } from "expo-router";
import { use } from "react";
import { ActivityIndicator, View } from "react-native";

import { chatQuery, chatTasksQuery, threadQuery } from "@clanki/client/data/chats";
import { getFaceState } from "@clanki/client/face";
import { getActivity } from "@clanki/client/tasks";
import { ChatView } from "#/components/chat-view.tsx";
import { ClankiFace } from "#/components/clanki-face.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { SpaceView } from "#/components/space-view.tsx";
import { useSpace } from "#/lib/connection.ts";
import { OpenSidebarContext } from "#/lib/open-sidebar.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import menuIcon from "../../../assets/menu.png";

export default function HomeScreen() {
  const space = useSpace();
  return space === null ? <ThreadScreen /> : <SpaceView savedName={space} />;
}

function ThreadScreen() {
  const openSidebar = use(OpenSidebarContext);
  const { data: thread, error, reload, isReloading } = useScreenQuery(threadQuery());

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ headerTitle: showFace }} />
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon={menuIcon}
          iconRenderingMode="template"
          accessibilityLabel="Menu"
          onPress={openSidebar}
        />
      </Stack.Toolbar>
      {thread === undefined ? (
        <Page>
          {error ? null : <ActivityIndicator accessibilityLabel="Loading" />}
          <LoadError
            title="Could not load the chat"
            error={error}
            isRetrying={isReloading}
            onRetry={reload}
          />
        </Page>
      ) : (
        <ChatView chatId={thread?.id ?? null} takesSharedItems />
      )}
    </View>
  );
}

// The header calls this as a function, where the face cannot load anything.
const showFace = () => <ThreadFace />;

/** At the top of the chat. The chat below loads the same, and says so when that failed. */
function ThreadFace() {
  const { data: thread } = useScreenQuery(threadQuery());
  const { data: tasks } = useScreenQuery(thread ? chatTasksQuery(thread.id) : null);
  const { data: chat } = useScreenQuery(thread ? chatQuery(thread.id) : null);
  const activity = getActivity(thread ?? undefined, tasks ?? []);
  return <ClankiFace size={56} state={getFaceState(activity, chat)} />;
}
