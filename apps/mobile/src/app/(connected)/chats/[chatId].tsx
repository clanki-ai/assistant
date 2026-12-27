import { Stack, useLocalSearchParams, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { useRef, useState } from "react";
import { ActivityIndicator, FlatList, KeyboardAvoidingView, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useApprovals } from "@clanki/client/approvals";
import {
  aiSettingsQuery,
  providersQuery,
  reloadAiSettings,
  reloadProviders,
} from "@clanki/client/data/ai-provider";
import {
  answerQuestion,
  changeChatModel,
  findOpenQuestion,
  isRunning as isChatRunning,
} from "@clanki/client/data/chats";
import { type ClientError, Refused, Unreachable, Unreadable } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ChatMessage } from "#/components/chat-message.tsx";
import { Composer } from "#/components/composer.tsx";
import { EdgeFade } from "#/components/edge-fade.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ModelPicker } from "#/components/model-picker.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { type PickedImage, pickImages } from "#/lib/pick-images.ts";
import { useChat } from "#/lib/use-chat.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { MAX_CHAT_IMAGES_PER_MESSAGE } from "@clanki/contracts/chats/images";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";
import type { ChatMessage as Message } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";

const END_THRESHOLD = 40;
/** Of a message field with one line, until it is measured. */
const COMPOSER_HEIGHT = 92;

export default function ChatScreen() {
  const params = useLocalSearchParams<{ chatId: string }>();
  const chatId = params.chatId === "new" ? null : params.chatId;
  const router = useRouter();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<Message>>(null);
  const [isAtEnd, setIsAtEnd] = useState(true);
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<readonly PickedImage[]>([]);
  const [isAttaching, setIsAttaching] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const providers = useScreenQuery(providersQuery());
  const retryProviders = useMutation(reloadProviders);
  const settings = useScreenQuery(chatId === null ? aiSettingsQuery() : null);
  const retrySettings = useMutation(reloadAiSettings);
  const [newChatChoice, setNewChatChoice] = useState<ModelChoice | null>(null);
  const changeModel = useMutation(changeChatModel);
  const { chat, error, load, isLoading, send, isSending, sendError, stop } = useChat(
    chatId,
    (message, id) => {
      // The user can have gone on writing after a failure.
      setDraft((current) => (current.trim() === message.text ? "" : current));
      setImages((current) => current.filter(({ image }) => !message.images.includes(image)));
      list.current?.scrollToOffset({ offset: 0 });
      router.setParams({ chatId: id });
    },
  );

  const approvals = useApprovals(chat, load);
  const openQuestion = chat && findOpenQuestion(chat);
  const answer = useMutation(answerQuestion);

  const attach = async () => {
    setIsAttaching(true);
    setAttachError(null);
    try {
      const picked = await pickImages(MAX_CHAT_IMAGES_PER_MESSAGE - images.length);
      setImages((current) => [...current, ...picked]);
    } catch {
      setAttachError("Choose another photo, or try again.");
    }
    setIsAttaching(false);
  };

  // Undefined until it is known.
  const modelChoice = chat ?? newChatChoice ?? settings.data?.chat;
  const bottomSpace = Math.max(insets.bottom, 12);
  const [footerHeight, setFooterHeight] = useState(COMPOSER_HEIGHT + bottomSpace);

  const isRunning = chat !== undefined && isChatRunning(chat);
  return (
    <KeyboardAvoidingView
      behavior="padding"
      // There is no home indicator above the keyboard.
      keyboardVerticalOffset={12 - bottomSpace}
      style={{ flex: 1 }}
    >
      {/* The padding for the keyboard does not move what is absolute, so that needs a parent. */}
      <View style={{ flex: 1 }}>
        <Stack.Screen options={{ title: chatId === null ? "New chat" : (chat?.title ?? "") }} />
        {/* Also without a chat: the blur of iOS is only turned off for a list that is there when the screen appears. */}
        <FlatList
          ref={list}
          inverted
          data={chat ? chat.messages.toReversed() : []}
          keyExtractor={({ id }) => String(id)}
          renderItem={({ item, index }) =>
            chat ? (
              <ChatMessage
                chatId={chat.id}
                message={item}
                isLatest={index === 0}
                approvals={approvals}
              />
            ) : null
          }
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
            paddingTop: footerHeight + 12,
            paddingBottom: headerHeight + 12,
          }}
          scrollIndicatorInsets={{ top: footerHeight, bottom: headerHeight }}
          automaticallyAdjustsScrollIndicatorInsets={false}
        />
        {chat ? null : (
          <View
            pointerEvents="none"
            style={{ position: "absolute", left: 20, right: 20, top: headerHeight + 20 }}
          >
            {chatId === null ? <BodyText isMuted>What can I do for you?</BodyText> : null}
            {chatId !== null && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
          </View>
        )}
        <EdgeFade edge="top" height={headerHeight + 16} />
        <EdgeFade edge="bottom" height={bottomSpace + 12} />
        <View
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            gap: 8,
            paddingHorizontal: 12,
            paddingBottom: bottomSpace,
          }}
        >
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
          <ErrorAlert title="Could not send your answer" error={answer.error} />
          <ErrorAlert title="Could not stop the answer" error={stop.error} />
          <LoadError
            title="Could not load the AI providers"
            // Without a server, the chat already says so.
            error={providers.data || error || sendError ? null : providers.error}
            isRetrying={retryProviders.isPending}
            onRetry={retryProviders.run}
          />
          <LoadError
            title="Could not load the model for new chats"
            error={settings.data || sendError || providers.error ? null : settings.error}
            isRetrying={retrySettings.isPending}
            onRetry={retrySettings.run}
          />
          <ErrorAlert title="Could not change the model" error={changeModel.error} />
          <ErrorAlert title="Could not add the photos" error={attachError} />
          <Composer
            isRunning={isRunning}
            isAsking={openQuestion !== undefined}
            isSending={isSending || answer.isPending}
            isStopping={stop.isPending}
            isAttaching={isAttaching}
            text={draft}
            images={images}
            renderModelPicker={(isCompact) =>
              providers.data && modelChoice !== undefined ? (
                <ModelPicker
                  providers={providers.data}
                  value={modelChoice}
                  isProviderFixed={chat !== undefined}
                  isCompact={isCompact}
                  onOpenSettings={() => router.push("/settings/providers")}
                  onChoose={(choice) =>
                    chat
                      ? changeModel.run({ chatId: chat.id, model: choice.model })
                      : setNewChatChoice(choice)
                  }
                />
              ) : null
            }
            onAttach={() => void attach()}
            onRemoveImage={(removed) =>
              setImages((current) => current.filter((image) => image !== removed))
            }
            onChangeText={setDraft}
            onSend={() => {
              stop.reset();
              answer.reset();
              const text = draft.trim();
              if (chat && openQuestion) {
                answer.run(
                  {
                    chatId: chat.id,
                    questionId: openQuestion.id,
                    reply: { type: "message", text },
                  },
                  { onSuccess: () => setDraft(""), onError: load },
                );
                return;
              }
              send({ text, images: images.map(({ image }) => image) }, newChatChoice ?? undefined);
            }}
            onStop={() => {
              if (chatId !== null) {
                stop.run(chatId);
              }
            }}
          />
        </View>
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
