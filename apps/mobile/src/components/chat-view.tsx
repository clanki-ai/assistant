import { Stack, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { requestCameraPermissionsAsync } from "expo-image-picker";
import { type ComponentRef, useRef, useState } from "react";
import { SymbolView } from "expo-symbols";
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Linking,
  Pressable,
  Text,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useApprovals } from "@clanki/client/approvals";
import { aiSettingsQuery, providersQuery } from "@clanki/client/data/ai-provider";
import {
  changeChatModel,
  chatQuery,
  chatTasksQuery,
  findWish,
  getText,
  isRunning as isChatRunning,
  needsAiSettings,
  stopChat,
  takeMessageBack,
} from "@clanki/client/data/chats";
import { withoutRepeat } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
import { useSendMessage } from "@clanki/client/send-message";
import { getRequestingTasks } from "@clanki/client/tasks";
import { ChatMessage } from "#/components/chat-message.tsx";
import { Button } from "#/components/button.tsx";
import { Composer } from "#/components/composer.tsx";
import { EdgeFade } from "#/components/edge-fade.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { LatestButton } from "#/components/latest-button.tsx";
import { LoadError } from "#/components/load-error.tsx";
import { ModelPicker } from "#/components/model-picker.tsx";
import { OngoingTasks } from "#/components/ongoing-tasks.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { TaskRequests } from "#/components/task-requests.tsx";
import { Welcome } from "#/components/welcome.tsx";
import { useUnfinishedInput } from "#/lib/app-update.ts";
import { type PickedImage, pickImages, readImage, takePhoto } from "#/lib/pick-images.ts";
import { type SharedItems, useSharedItems } from "#/lib/shared-items.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { MAX_CHAT_IMAGES_PER_MESSAGE } from "@clanki/contracts/chats/images";
import { withoutSilence } from "@clanki/contracts/chats/silence";
import type { ChatMessage as Message } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";

const END_THRESHOLD = 40;
/** Of a message field with one line, until it is measured. */
const COMPOSER_HEIGHT = 52;

const ANY_PART = { viewAreaCoveragePercentThreshold: 0 };

const ATTACH_ERROR = "Choose another photo, or try again.";

type ChatViewProps = {
  chatId: string | null;
  /** Whether what the owner shares from another app goes into the message field. */
  takesSharedItems?: boolean;
};

/** The thread or one of its tasks. Without an ID, the first message makes the thread. */
export function ChatView({ chatId, takesSharedItems = false }: ChatViewProps) {
  const router = useRouter();
  const colors = useColors();
  const headerHeight = useHeaderHeight();
  const insets = useSafeAreaInsets();
  const list = useRef<FlatList<Message>>(null);
  const offset = useRef(0);
  const request = useRef<ComponentRef<typeof View>>(null);
  // Until the user scrolls, the top of a card stays in view while the heights around it change.
  const heldWishId = useRef<number | null>(null);
  const scrolledWishId = useRef<number | null>(null);
  // With its ID, because the list stays when a new thread starts.
  const [scrolledBackChatId, setScrolledBackChatId] = useState<string | null>(null);
  const isAtEnd = scrolledBackChatId === null || scrolledBackChatId !== chatId;
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<readonly PickedImage[]>([]);
  const [isPicking, setIsPicking] = useState(false);
  const [attachError, setAttachError] = useState<string | null>(null);
  const [isCameraRefused, setIsCameraRefused] = useState(false);
  const providers = useScreenQuery(providersQuery());
  const settings = useScreenQuery(chatId === null ? aiSettingsQuery() : null);
  const [newChatChoice, setNewChatChoice] = useState<ModelChoice | null>(null);
  const changeModel = useMutation(changeChatModel);
  const returnText = (text: string) =>
    setDraft((current) => (current.trim() === "" ? text : current));

  const scrollToLatest = () => {
    scrolledWishId.current = heldWishId.current;
    list.current?.scrollToOffset({ offset: 0 });
  };

  /** With its top in view, because a card can be higher than the screen. */
  const showRequest = (animated = true) =>
    request.current?.measureInWindow((_x, top) => {
      const target = Math.max(0, offset.current + headerHeight + 12 - top);
      if (Math.abs(target - offset.current) >= 1) {
        list.current?.scrollToOffset({ offset: target, animated });
      }
    });

  const {
    data: chat,
    error,
    reload,
    isReloading,
  } = useScreenQuery(chatId === null ? null : chatQuery(chatId));
  const {
    send,
    isSending,
    error: sendError,
  } = useSendMessage({ chatId: chatId ?? undefined, chat });
  const stop = useMutation(stopChat);
  useUnfinishedInput(draft.trim() !== "" || images.length > 0 || isSending);

  // `OngoingTasks` says so when these did not load.
  const { data: tasks } = useScreenQuery(chat?.parentId === null ? chatTasksQuery(chat.id) : null);
  const requesting = getRequestingTasks(tasks ?? []);
  const approvals = useApprovals(chat, tasks, reload);
  const wish = chat ? findWish(chat) : null;
  const holdRequest = () => {
    const wishId = wish?.messageId ?? null;
    if (
      wishId !== null &&
      scrolledWishId.current !== wishId &&
      (isAtEnd || heldWishId.current === wishId)
    ) {
      heldWishId.current = wishId;
      showRequest(false);
    }
    // It was answered on another device.
    if (wishId === null && heldWishId.current !== null) {
      if (scrolledWishId.current !== heldWishId.current) {
        scrollToLatest();
      }
      heldWishId.current = null;
    }
  };
  // Not in the message, which is gone once this worked.
  const takeBack = useMutation(takeMessageBack);
  const handleTakeBack = (message: Message) => {
    if (chatId !== null) {
      takeBack.run(
        { chatId, messageId: message.id },
        { onSuccess: () => returnText(getText(message)), onError: reload },
      );
    }
  };

  const room = MAX_CHAT_IMAGES_PER_MESSAGE - images.length;
  const attach = async (uris: readonly string[]) => {
    setAttachError(null);
    setImages((current) => [...current, ...uris.map((uri) => ({ id: uri, uri, image: null }))]);
    // One at a time, because a few large photos together do not fit in memory.
    for (const id of uris) {
      try {
        const read = await readImage(id);
        setImages((current) => current.map((image) => (image.id === id ? { id, ...read } : image)));
      } catch {
        setImages((current) => current.filter((image) => image.id !== id));
        setAttachError(ATTACH_ERROR);
      }
    }
  };
  const pick = async (choose: () => Promise<string[]>) => {
    setIsPicking(true);
    setAttachError(null);
    setIsCameraRefused(false);
    try {
      void attach(await choose());
    } catch {
      setAttachError(ATTACH_ERROR);
    }
    setIsPicking(false);
  };
  const attachFromCamera = async () => {
    const { granted } = await requestCameraPermissionsAsync();
    if (granted) {
      await pick(takePhoto);
    } else {
      setAttachError(null);
      setIsCameraRefused(true);
    }
  };
  const addShared = async ({ text, imageUris }: SharedItems) => {
    if (text !== "") {
      setDraft((current) => (current.trim() === "" ? text : `${current}\n${text}`));
    }
    if (imageUris.length > 0) {
      await attach(imageUris.slice(0, room));
    }
    if (imageUris.length > room) {
      setAttachError(
        `A message can have ${MAX_CHAT_IMAGES_PER_MESSAGE} photos, so the rest was left out.`,
      );
    }
  };
  useSharedItems(takesSharedItems ? addShared : null);

  // Undefined until it is known.
  const modelChoice = chat ?? newChatChoice ?? settings.data?.chat;
  const bottomSpace = Math.max(insets.bottom + 8, 12);
  const [footerHeight, setFooterHeight] = useState(COMPOSER_HEIGHT + bottomSpace);

  // Null until the list is there, or the notice would show for a moment.
  const [visibleIds, setVisibleIds] = useState<readonly number[] | null>(null);
  // React Native refuses another function later. The React Compiler keeps this one.
  const showVisible = ({ viewableItems }: { viewableItems: ReadonlyArray<{ item: Message }> }) =>
    setVisibleIds(viewableItems.map(({ item }) => item.id));
  // Not while the user sees the card itself.
  const notice =
    wish !== null &&
    (wish.messageId === null || (visibleIds !== null && !visibleIds.includes(wish.messageId)))
      ? wish
      : null;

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
        <Stack.Screen options={{ title: chat?.parentId ? chat.title : "Chat" }} />
        {/* Also without a chat: the blur of iOS is only turned off for a list that is there when the screen appears. */}
        <FlatList
          ref={list}
          inverted
          data={chat ? withoutSilence(chat.messages).toReversed() : []}
          keyExtractor={({ id }) => String(id)}
          renderItem={({ item, index }) =>
            chat ? (
              <ChatMessage
                chat={chat}
                message={item}
                isLatest={index === 0}
                approvals={approvals}
                requestRef={item.id === wish?.messageId ? request : null}
                onTakeBack={takeBack.isPending ? null : handleTakeBack}
              />
            ) : null
          }
          // The list is upside down, so this is its end.
          ListHeaderComponent={
            requesting.length === 0 ? undefined : (
              <View style={{ gap: 20 }}>
                {requesting.map((task) => (
                  <TaskRequests key={task.id} task={task} approvals={approvals} />
                ))}
              </View>
            )
          }
          // Keeps the place of a user who reads back. Not at the last message, because the answer itself grows.
          maintainVisibleContentPosition={
            isAtEnd ? undefined : { minIndexForVisible: requesting.length === 0 ? 1 : 2 }
          }
          onScroll={({ nativeEvent: { contentOffset, contentSize, layoutMeasurement } }) => {
            // The user can pull a list further than it goes, also one that is too short to scroll.
            const furthest = contentSize.height - layoutMeasurement.height;
            offset.current = contentOffset.y;
            // The place was measured before the list had its last height.
            if (heldWishId.current !== null && scrolledWishId.current !== heldWishId.current) {
              showRequest(false);
            }
            const distance = Math.min(contentOffset.y, furthest);
            setScrolledBackChatId(distance < END_THRESHOLD ? null : chatId);
          }}
          onContentSizeChange={holdRequest}
          onScrollBeginDrag={() => {
            scrolledWishId.current = wish?.messageId ?? null;
          }}
          onViewableItemsChanged={showVisible}
          viewabilityConfig={ANY_PART}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
          contentInsetAdjustmentBehavior="never"
          // The list is upside down.
          contentContainerStyle={{
            flexGrow: 1,
            justifyContent: "flex-end",
            gap: 20,
            paddingHorizontal: 16,
            paddingTop: footerHeight + 36,
            paddingBottom: headerHeight + 12,
          }}
          scrollIndicatorInsets={{ top: footerHeight, bottom: headerHeight }}
          automaticallyAdjustsScrollIndicatorInsets={false}
        />
        {chat ? null : (
          <View
            pointerEvents="none"
            style={{
              position: "absolute",
              left: 20,
              right: 20,
              top: headerHeight,
              bottom: footerHeight,
              justifyContent: "center",
            }}
          >
            {chatId === null ? <Welcome /> : null}
            {chatId !== null && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
          </View>
        )}
        <EdgeFade edge="top" height={headerHeight + 12} />
        <EdgeFade edge="bottom" height={footerHeight + 24} />
        {/* Would cover the choices of a card. */}
        {isAtEnd || wish ? null : (
          <LatestButton bottom={footerHeight + 12} onPress={scrollToLatest} />
        )}
        <View
          pointerEvents="box-none"
          onLayout={({ nativeEvent }) => setFooterHeight(nativeEvent.layout.height)}
          style={{
            position: "absolute",
            left: 0,
            right: 0,
            bottom: 0,
            gap: 8,
            paddingHorizontal: 16,
            paddingBottom: bottomSpace,
          }}
        >
          {chat?.parentId === null ? (
            <OngoingTasks threadId={chat.id} onShowRequests={scrollToLatest} />
          ) : null}
          <LoadError
            title="Could not load the chat"
            error={withoutRepeat(error, sendError)}
            isRetrying={isReloading}
            onRetry={reload}
          />
          <ErrorAlert
            title="Could not send the message"
            error={sendError}
            action={sendError && needsAiSettings(sendError) ? <SetupHint /> : null}
          />
          <ErrorAlert title="Could not stop the answer" error={stop.error} />
          <LoadError
            title="Could not load the AI"
            // Without a server, the chat already says so.
            error={providers.data || error || sendError ? null : providers.error}
            isRetrying={providers.isReloading}
            onRetry={providers.reload}
          />
          <LoadError
            title="Could not load the model"
            error={settings.data || sendError || providers.error ? null : settings.error}
            isRetrying={settings.isReloading}
            onRetry={settings.reload}
          />
          <ErrorAlert title="Could not take the message back" error={takeBack.error} />
          <ErrorAlert title="Could not change the model" error={changeModel.error} />
          <ErrorAlert title="Could not add the photos" error={attachError} />
          <ErrorAlert
            title="Could not open the camera"
            error={isCameraRefused ? "Clanki may not use the camera. Allow it in Settings." : null}
            action={<Button label="Open Settings" onPress={() => void Linking.openSettings()} />}
          />
          {notice === null ? null : (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={notice.text}
              onPress={() => (notice.messageId === null ? router.dismissTo("/") : showRequest())}
              style={({ pressed }) => ({
                minHeight: 44,
                flexDirection: "row",
                alignItems: "center",
                gap: 12,
                paddingVertical: 10,
                paddingHorizontal: 16,
                borderRadius: 22,
                borderCurve: "continuous",
                backgroundColor: pressed ? colors.border : colors.card,
              })}
            >
              <Text
                maxFontSizeMultiplier={1.5}
                style={{ flex: 1, color: colors.text, fontSize: 15, lineHeight: 20 }}
              >
                {notice.text}
              </Text>
              <SymbolView
                name={notice.messageId === null ? "chevron.right" : "arrow.down"}
                size={14}
                weight="semibold"
                tintColor={colors.mutedText}
              />
            </Pressable>
          )}
          <Composer
            // Not while it only waits for the user, who decides in the card.
            canStop={isRunning && (wish === null || wish.messageId === null)}
            isSending={isSending}
            isStopping={stop.isPending}
            isAttaching={isPicking || images.some(({ image }) => image === null)}
            text={draft}
            images={images}
            modelPicker={
              providers.data && modelChoice !== undefined ? (
                <ModelPicker
                  providers={providers.data}
                  value={modelChoice}
                  isProviderFixed={chat ? chat.parentId !== null : false}
                  onOpenSettings={() => router.push("/settings/providers")}
                  onChoose={(choice) =>
                    chat ? changeModel.run({ chatId: chat.id, choice }) : setNewChatChoice(choice)
                  }
                />
              ) : null
            }
            onTakePhoto={() => void attachFromCamera()}
            onChoosePhotos={() => void pick(() => pickImages(room))}
            onRemoveImage={(removed) =>
              setImages((current) => current.filter(({ id }) => id !== removed.id))
            }
            onChangeText={setDraft}
            onSend={() => {
              stop.reset();
              const text = draft.trim();
              setDraft("");
              const message = { text, images: images.flatMap(({ image }) => image ?? []) };
              send(message, {
                modelChoice: newChatChoice ?? undefined,
                onSent: () => {
                  // It is back in the field when it seemed to fail. The user can have gone on writing.
                  setDraft((current) => (current.trim() === text ? "" : current));
                  setImages((current) =>
                    current.filter(
                      ({ image }) => image === null || !message.images.includes(image),
                    ),
                  );
                  scrollToLatest();
                },
                onFailed: () => returnText(text),
              });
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
