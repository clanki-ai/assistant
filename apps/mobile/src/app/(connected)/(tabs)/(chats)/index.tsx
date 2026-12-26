import { Stack, useRouter } from "expo-router";
import { ActivityIndicator, FlatList, Pressable, RefreshControl, Text, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { useColors } from "#/lib/theme.ts";
import { useChats } from "#/lib/use-chats.ts";
import type { ChatSummary } from "@clanki/contracts/chats/types";

const ACTIVITY_LABELS = { running: "Answering", waiting: "Waiting for your approval" };

export default function ChatsScreen() {
  const router = useRouter();
  const { chats, error, isRefreshing, refresh } = useChats();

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
      <FlatList
        contentInsetAdjustmentBehavior="automatic"
        contentContainerStyle={{ paddingBottom: 20 }}
        data={chats ?? []}
        keyExtractor={({ id }) => id}
        renderItem={({ item }) => <ChatRow chat={item} onPress={() => open(item.id)} />}
        ItemSeparatorComponent={Separator}
        refreshControl={<RefreshControl refreshing={isRefreshing} onRefresh={refresh} />}
        ListHeaderComponent={
          error || !chats ? (
            <View style={{ padding: 20 }}>
              {!chats && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
              <LoadError
                title="Could not load the chats"
                error={error}
                isRetrying={isRefreshing}
                onRetry={refresh}
              />
            </View>
          ) : undefined
        }
        ListEmptyComponent={
          chats && !error ? (
            <View style={{ padding: 20 }}>
              <BodyText isMuted>No chats yet</BodyText>
            </View>
          ) : undefined
        }
      />
    </>
  );
}

function Separator() {
  return <View style={{ height: 1, marginLeft: 20, backgroundColor: useColors().border }} />;
}

function ChatRow({ chat, onPress }: { chat: ChatSummary; onPress: () => void }) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 56,
        paddingVertical: 14,
        paddingHorizontal: 20,
        justifyContent: "center",
        gap: 2,
        backgroundColor: pressed ? colors.card : colors.background,
      })}
    >
      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 17 }}>
        {chat.title}
      </Text>
      {chat.activity === "idle" ? null : (
        <Text style={{ color: colors.mutedText, fontSize: 15 }}>
          {ACTIVITY_LABELS[chat.activity]}
        </Text>
      )}
    </Pressable>
  );
}
