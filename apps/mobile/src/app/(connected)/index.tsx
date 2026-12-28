import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { reloadThread, threadQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { ChatView } from "#/components/chat-view.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import menuIcon from "../../../assets/menu.png";

export default function ThreadScreen() {
  const router = useRouter();
  const { data: thread, error } = useScreenQuery(threadQuery());
  const retry = useMutation(reloadThread);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Menu icon={menuIcon} iconRenderingMode="template" accessibilityLabel="Menu">
          <Stack.Toolbar.MenuAction icon="square.grid.2x2" onPress={() => router.push("/apps")}>
            Apps
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="tablecells" onPress={() => router.push("/entities")}>
            Data
          </Stack.Toolbar.MenuAction>
          <Stack.Toolbar.MenuAction icon="bolt" onPress={() => router.push("/automations")}>
            Automations
          </Stack.Toolbar.MenuAction>
          {/* An inline menu, for the line above it. */}
          <Stack.Toolbar.Menu inline>
            <Stack.Toolbar.MenuAction icon="gearshape" onPress={() => router.push("/settings")}>
              Settings
            </Stack.Toolbar.MenuAction>
          </Stack.Toolbar.Menu>
        </Stack.Toolbar.Menu>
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
        <ChatView chatId={thread?.id ?? null} />
      )}
    </View>
  );
}
