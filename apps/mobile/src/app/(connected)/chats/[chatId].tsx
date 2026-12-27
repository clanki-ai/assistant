import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { isRunning as isChatRunning } from "@clanki/client/data/chats";
import { type ClientError, Refused, Unreachable, Unreadable } from "@clanki/client/errors";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ChatMessage } from "#/components/chat-message.tsx";
import { Composer } from "#/components/composer.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { useApprovals } from "#/lib/use-approvals.ts";
import { useChat } from "#/lib/use-chat.ts";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";
import type { ChatMessage as Message } from "@clanki/contracts/chats/types";

const END_THRESHOLD = 40;

export default function ChatScreen() {
  const params = useLocalSearchParams<{ chatId: string }>();
  const chatId = params.chatId === "new" ? null : params.chatId;
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<Message>>(null);
  const [isAtEnd, setIsAtEnd] = useState(true);
  const [draft, setDraft] = useState("");
  const { chat, error, load, isLoading, send, isSending, sendError, stop } = useChat(
    chatId,
    (text, id) => {
      // The user can have gone on writing after a failure.
      setDraft((current) => (current.trim() === text ? "" : current));
      list.current?.scrollToOffset({ offset: 0 });
      router.setParams({ chatId: id });
    },
  );

  const approvals = useApprovals(chat, load);

  const isRunning = chat !== undefined && isChatRunning(chat);
  const bottomSpace = Math.max(insets.bottom, 12);
  return (
    <KeyboardAvoidingView
      behavior="padding"
      // There is no home indicator above the keyboard.
      keyboardVerticalOffset={headerHeight - bottomSpace + 12}
      style={{ flex: 1 }}
    >
      <Stack.Screen options={{ title: chatId === null ? "New chat" : (chat?.title ?? "") }} />
      {chat ? (
        <FlatList
          ref={list}
          inverted
          data={chat.messages.toReversed()}
          keyExtractor={({ id }) => String(id)}
          renderItem={({ item }) => (
            <ChatMessage chatId={chat.id} message={item} approvals={approvals} />
          )}
          // Keeps the place of a user who reads back. From 1, because the answer itself grows.
          maintainVisibleContentPosition={isAtEnd ? undefined : { minIndexForVisible: 1 }}
          onScroll={({ nativeEvent }) => setIsAtEnd(nativeEvent.contentOffset.y < END_THRESHOLD)}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          // The list is upside down.
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "flex-end",
            gap: 20,
            paddingHorizontal: 20,
            paddingTop: 12,
            paddingBottom: 12,
          }}
        />
      ) : (
        <View style={{ flex: 1, paddingHorizontal: 20, paddingTop: 20 }}>
          {chatId === null ? <BodyText isMuted>What can I do for you?</BodyText> : null}
          {chatId !== null && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
        </View>
      )}
      <View style={{ gap: 8, paddingHorizontal: 12, paddingBottom: bottomSpace }}>
        <LoadError
          title="Could not load the chat"
          error={sendError ? null : error}
          isRetrying={isLoading}
          onRetry={load}
        />
        <SendError
          error={sendError}
          isNewChat={chatId === null}
          onOpenChats={() => router.back()}
        />
        <ErrorAlert title="Could not stop the answer" error={stop.error} />
        <Composer
          isRunning={isRunning}
          isSending={isSending}
          isStopping={stop.isPending}
          text={draft}
          onChangeText={setDraft}
          onSend={() => {
            stop.reset();
            send(draft.trim());
          }}
          onStop={() => {
            if (chatId !== null) {
              stop.run(chatId);
            }
          }}
        />
      </View>
    </KeyboardAvoidingView>
  );
}

type SendErrorProps = { error: ClientError | null; isNewChat: boolean; onOpenChats: () => void };

function SendError({ error, isNewChat, onOpenChats }: SendErrorProps) {
  // Without an ID, only the user can see whether the message arrived.
  if (isNewChat && (error instanceof Unreachable || error instanceof Unreadable)) {
    return (
      <ErrorAlert
        title="Your message may have arrived"
        error="The server did not confirm it. Look in your chats before you send it again."
        action={<Button label="Open chats" onPress={onOpenChats} />}
      />
    );
  }
  return (
    <ErrorAlert
      title="Could not send the message"
      error={error}
      action={error instanceof Refused && error.code === AI_NOT_CONFIGURED ? <SetupHint /> : null}
    />
  );
}
