import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { reloadThread, threadQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { ChatView } from "#/components/chat-view.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { Page } from "#/components/page.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function ThreadScreen() {
  const router = useRouter();
  const { data: thread, error } = useScreenQuery(threadQuery());
  const retry = useMutation(reloadThread);

  return (
    <View style={{ flex: 1 }}>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="gearshape"
          accessibilityLabel="Settings"
          onPress={() => router.push("/settings")}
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
        <ChatView chatId={thread?.id ?? null} />
      )}
    </View>
  );
}
