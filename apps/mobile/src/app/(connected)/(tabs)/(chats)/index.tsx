import { Stack, useRouter } from "expo-router";

import { chatsQuery, reloadChats } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { ItemList, ListRow } from "#/components/item-list.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

const ACTIVITY_LABELS = {
  idle: [],
  running: ["Answering"],
  waiting: ["Waiting for your approval"],
};

export default function ChatsScreen() {
  const router = useRouter();
  const { data: chats, error } = useScreenQuery(chatsQuery());
  const refresh = useMutation(reloadChats);

  const open = (chatId: string) => router.push({ pathname: "/chats/[chatId]", params: { chatId } });

  return (
    <>
      <Stack.Toolbar placement="left">
        <Stack.Toolbar.Button
          icon="gearshape"
          accessibilityLabel="Settings"
          onPress={() => router.push("/settings")}
        />
      </Stack.Toolbar>
      <Stack.Toolbar placement="right">
        <Stack.Toolbar.Button
          icon="square.and.pencil"
          accessibilityLabel="New chat"
          onPress={() => open("new")}
        />
      </Stack.Toolbar>
      <ItemList
        items={chats}
        getKey={({ id }) => id}
        renderItem={({ id, title, activity }) => (
          <ListRow title={title} details={ACTIVITY_LABELS[activity]} onPress={() => open(id)} />
        )}
        emptyText="No chats yet"
        errorTitle="Could not load the chats"
        error={error}
        isRefreshing={refresh.isPending}
        onRefresh={refresh.run}
      />
    </>
  );
}
