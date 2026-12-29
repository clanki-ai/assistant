import { Stack } from "expo-router";
import { use } from "react";
import { ActivityIndicator, View } from "react-native";

import { reloadThread, threadQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { ChatView } from "#/components/chat-view.tsx";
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
  const { data: thread, error } = useScreenQuery(threadQuery());
  const retry = useMutation(reloadThread);

  return (
    <View style={{ flex: 1 }}>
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
            isRetrying={retry.isPending}
            onRetry={retry.run}
          />
        </Page>
      ) : (
        <ChatView chatId={thread?.id ?? null} takesSharedItems />
      )}
    </View>
  );
}
