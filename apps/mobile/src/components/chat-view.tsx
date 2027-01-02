import { Stack, useRouter } from "expo-router";
import { useHeaderHeight } from "expo-router/react-navigation";
import { requestCameraPermissionsAsync } from "expo-image-picker";
import { type ComponentRef, useRef, useState } from "react";
import { SymbolView } from "expo-symbols";
import {
  ActivityIndicator,
  FlatList,
  Linking,
  Pressable,
  Text,
  View,
  type ViewProps,
} from "react-native";
import { KeyboardAvoidingView, KeyboardStickyView } from "react-native-keyboard-controller";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useApprovals } from "@clanki/client/approvals";
import { aiSettingsQuery, providersQuery } from "@clanki/client/data/ai-provider";
import {
  changeChatModel,
  chatQuery,
  chatTasksQuery,
  findWish,
  getText,
  needsAiSettings,
  takeMessageBack,
} from "@clanki/client/data/chats";
import { CurrentRequestContext, findCurrentRequest } from "@clanki/client/current-request";
import { withoutRepeat } from "@clanki/client/errors";
import { useMutation } from "@clanki/client/react";
import { getTimeHeading, useToday } from "@clanki/client/message-times";
import { useOlderMessages } from "@clanki/client/older-messages";
import { useSendMessage } from "@clanki/client/send-message";
import { getRequestingTasks } from "@clanki/client/tasks";
import { ChatMessage } from "#/components/chat-message.tsx";
import { Button } from "#/components/button.tsx";
import { ConnectAi } from "#/components/connect-ai.tsx";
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
import { isImage, type PickedFile, pickFiles, readFile } from "#/lib/pick-files.ts";
import { type PickedImage, pickImages, readImage, takePhoto } from "#/lib/pick-images.ts";
import { type SharedItems, useSharedItems } from "#/lib/shared-items.ts";
import { ATTENTION, requestColors, useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import { ChatFileError } from "@clanki/contracts/chats/files";
import { MAX_CHAT_ATTACHMENTS_PER_MESSAGE } from "@clanki/contracts/chats/images";
import { withoutSilence } from "@clanki/contracts/chats/silence";
import type { ChatMessage as Message } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";

const END_THRESHOLD = 40;
/** Of a message field with one line, until it is measured. */
const COMPOSER_HEIGHT = 52;

const MESSAGE_GAP = 20;

/** The list is upside down, so its first row is its end: what the tasks ask, and the space behind the footer. */
const END_ROW = null;
type Row = Message | typeof END_ROW;

/** In a short chat, the end takes the space that is left, so that it starts at the same place in any chat. */
function Cell({ item, style, ...props }: ViewProps & { item: Row }) {
  return <View {...props} style={[style, item === END_ROW && { flexGrow: 1 }]} />;
}

const ANY_PART = { viewAreaCoveragePercentThreshold: 0 };

const ATTACH_ERROR = "Choose another photo or file, or try again.";
const TOO_MANY = `A message can have ${MAX_CHAT_ATTACHMENTS_PER_MESSAGE} photos and files, so the rest was left out.`;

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
  const list = useRef<FlatList<Row>>(null);
  const offset = useRef(0);
  const request = useRef<ComponentRef<typeof View>>(null);
  const taskRequests = useRef<ComponentRef<typeof View>>(null);
  // Until the user scrolls, the top of a card stays in view while the heights around it change.
  const heldWishId = useRef<number | null>(null);
  const scrolledWishId = useRef<number | null>(null);
  // With its ID, because the list stays when a new thread starts.
  const [scrolledBackChatId, setScrolledBackChatId] = useState<string | null>(null);
  const isAtEnd = scrolledBackChatId === null || scrolledBackChatId !== chatId;
  const [draft, setDraft] = useState("");
  const [images, setImages] = useState<readonly PickedImage[]>([]);
  const [files, setFiles] = useState<readonly PickedFile[]>([]);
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
  const showTop = (card: ComponentRef<typeof View> | null, animated = true) =>
    card?.measureInWindow((_x, top) => {
      const target = Math.max(0, offset.current + headerHeight + 12 - top);
      if (Math.abs(target - offset.current) >= 1) {
        list.current?.scrollToOffset({ offset: target, animated });
      }
    });
  const showRequest = (animated = true) => showTop(request.current, animated);
  const showTaskRequests = () => {
    scrolledWishId.current = heldWishId.current;
    showTop(taskRequests.current);
  };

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
  const older = useOlderMessages(chat);
  const today = useToday();
  const rows: Row[] = chat ? [END_ROW, ...withoutSilence(chat.messages).toReversed()] : [];
  useUnfinishedInput(draft.trim() !== "" || images.length + files.length > 0 || isSending);

  // `OngoingTasks` says so when these did not load.
  const { data: tasks } = useScreenQuery(chat?.parentId === null ? chatTasksQuery(chat.id) : null);
  const requesting = getRequestingTasks(tasks ?? []);
  const approvals = useApprovals(chat, tasks, reload);
  const currentRequest = findCurrentRequest(chat, tasks ?? []);
  const wish = chat ? findWish(chat) : null;
  const isWaited = wish?.isWaiting ?? false;
  const noticeText = isWaited ? requestColors.text : colors.text;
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

  const room = MAX_CHAT_ATTACHMENTS_PER_MESSAGE - images.length - files.length;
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
  const attachFiles = async () => {
    setIsPicking(true);
    setAttachError(null);
    setIsCameraRefused(false);
    try {
      const picked = await pickFiles(fileTypes);
      const added = picked.slice(0, room);
      const uris = added.filter((file) => isImage(file)).map(({ uri }) => uri);
      // Not awaited: they show at once, but take longer to read than files.
      void attach(uris);
      for (const file of added.filter((other) => !isImage(other))) {
        const read = await readFile(file, fileTypes);
        setFiles((current) => [...current, read]);
      }
      if (picked.length > room) {
        setAttachError(TOO_MANY);
      }
    } catch (error_) {
      setAttachError(error_ instanceof ChatFileError ? error_.message : ATTACH_ERROR);
    }
    setIsPicking(false);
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
      setAttachError(TOO_MANY);
    }
  };
  useSharedItems(takesSharedItems ? addShared : null);

  // Undefined until it is known.
  const modelChoice = chat ?? newChatChoice ?? settings.data?.chat;
  // A server up to 0.1.19 also has no model while an AI is signed in, until the user picks one.
  const needsAi =
    chatId === null &&
    modelChoice === null &&
    providers.data?.every(({ status }) => status.state !== "ready") === true;
  // Until the providers are there, only images, which each of them takes.
  const fileTypes =
    providers.data?.find(({ name }) => name === modelChoice?.provider)?.fileTypes ?? [];
  const bottomSpace = Math.max(insets.bottom + 8, 12);
  // There is no home indicator above the keyboard.
  const keyboardOffset = bottomSpace - 12;
  const [footerHeight, setFooterHeight] = useState(COMPOSER_HEIGHT + bottomSpace);

  // Null until the list is there, or the notice would show for a moment.
  const [visibleRows, setVisibleRows] = useState<readonly Row[] | null>(null);
  // React Native refuses another function later. The React Compiler keeps this one.
  const showVisible = ({ viewableItems }: { viewableItems: ReadonlyArray<{ item: Row }> }) =>
    setVisibleRows(viewableItems.map(({ item }) => item));
  // Not while the user sees the card itself.
  const notice =
    wish !== null &&
    (wish.messageId === null ||
      (visibleRows !== null && !visibleRows.some((row) => row?.id === wish.messageId)))
      ? wish
      : null;

  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: chat?.parentId ? chat.title : "Chat" }} />
      <KeyboardAvoidingView
        // Moves the list and only then resizes it, because a new layout for each frame would stutter.
        behavior="translate-with-padding"
        keyboardVerticalOffset={-keyboardOffset}
        style={{ flex: 1 }}
      >
        {/* Also without a chat: the blur of iOS is only turned off for a list that is there when the screen appears. */}
        <CurrentRequestContext value={currentRequest}>
          <FlatList
            ref={list}
            inverted
            data={rows}
            CellRendererComponent={Cell}
            keyExtractor={(row) => (row === END_ROW ? "end" : String(row.id))}
            renderItem={({ item, index }) =>
              item === END_ROW ? (
                <View
                  ref={taskRequests}
                  style={{
                    gap: MESSAGE_GAP,
                    // The list already puts a gap after the last message.
                    paddingBottom: footerHeight + (requesting.length === 0 ? 0 : MESSAGE_GAP),
                  }}
                >
                  {requesting.map((task) => (
                    <TaskRequests key={task.id} task={task} approvals={approvals} />
                  ))}
                </View>
              ) : chat ? (
                <ChatMessage
                  chat={chat}
                  message={item}
                  heading={getTimeHeading(item, rows[index + 1], today)}
                  isLatest={index === 1}
                  approvals={approvals}
                  requestRef={item.id === wish?.messageId ? request : null}
                  onTakeBack={takeBack.isPending ? null : handleTakeBack}
                />
              ) : null
            }
            onEndReached={older.loadMore}
            onEndReachedThreshold={1}
            // At the top, because the list is upside down. Nothing while it is empty, or iOS would keep it in
            // view when the first messages arrive, and not the end.
            ListFooterComponent={
              older.isLoading ? (
                <ActivityIndicator accessibilityLabel="Loading" />
              ) : older.error ? (
                <LoadError
                  title="Could not load older messages"
                  error={older.error}
                  isRetrying={false}
                  onRetry={older.retry}
                />
              ) : undefined
            }
            // Keeps the place of a user who reads back, by a row that is before the last message, because the
            // answer itself grows. At the end it holds the end. Never undefined: once it is set again, iOS
            // makes up for all that changed since it was last set, and the list jumps.
            maintainVisibleContentPosition={{ minIndexForVisible: isAtEnd ? 0 : 2 }}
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
              gap: MESSAGE_GAP,
              paddingHorizontal: 16,
              paddingBottom: headerHeight + 12,
            }}
            scrollIndicatorInsets={{ top: footerHeight, bottom: headerHeight }}
            automaticallyAdjustsScrollIndicatorInsets={false}
          />
        </CurrentRequestContext>
      </KeyboardAvoidingView>
      {chat ? null : (
        <KeyboardAvoidingView
          pointerEvents={needsAi ? "box-none" : "none"}
          behavior="padding"
          keyboardVerticalOffset={-keyboardOffset}
          style={{ position: "absolute", left: 20, right: 20, top: 0, bottom: 0 }}
        >
          <View
            pointerEvents="box-none"
            style={{
              flex: 1,
              justifyContent: "center",
              marginTop: headerHeight,
              marginBottom: footerHeight,
            }}
          >
            {needsAi ? <ConnectAi /> : chatId === null ? <Welcome /> : null}
            {chatId !== null && !error ? <ActivityIndicator accessibilityLabel="Loading" /> : null}
          </View>
        </KeyboardAvoidingView>
      )}
      <EdgeFade edge="top" height={headerHeight + 12} />
      <KeyboardStickyView
        pointerEvents="box-none"
        offset={{ opened: keyboardOffset }}
        style={{ position: "absolute", left: 0, right: 0, top: 0, bottom: 0 }}
      >
        <EdgeFade edge="bottom" height={footerHeight + MESSAGE_GAP} />
        {/* Would cover the choices of a card. */}
        <LatestButton
          isShown={!isAtEnd && !wish}
          bottom={footerHeight + 12}
          onPress={scrollToLatest}
        />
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
            <OngoingTasks
              threadId={chat.id}
              onShowRequests={showTaskRequests}
              isAway={visibleRows !== null && !visibleRows.includes(END_ROW)}
              currentRequest={currentRequest}
            />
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
          <ErrorAlert title="Could not add the photos or files" error={attachError} />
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
                backgroundColor: isWaited ? ATTENTION : colors.card,
                opacity: pressed ? 0.7 : 1,
              })}
            >
              <Text
                maxFontSizeMultiplier={1.5}
                style={{ flex: 1, color: noticeText, fontSize: 15, lineHeight: 20 }}
              >
                {notice.text}
              </Text>
              <SymbolView
                name={notice.messageId === null ? "chevron.right" : "arrow.down"}
                size={14}
                weight="semibold"
                tintColor={noticeText}
              />
            </Pressable>
          )}
          {needsAi ? null : (
            <Composer
              isSending={isSending}
              isAttaching={isPicking || images.some(({ image }) => image === null)}
              text={draft}
              images={images}
              files={files}
              hasRoom={room > 0}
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
              onChooseFiles={() => void attachFiles()}
              onRemoveFile={(removed) =>
                setFiles((current) => current.filter(({ id }) => id !== removed.id))
              }
              onRemoveImage={(removed) =>
                setImages((current) => current.filter(({ id }) => id !== removed.id))
              }
              onChangeText={setDraft}
              onSend={() => {
                const text = draft.trim();
                setDraft("");
                const message = {
                  text,
                  images: images.flatMap(({ image }) => image ?? []),
                  files: files.map(({ file }) => file),
                };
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
                    setFiles((current) =>
                      current.filter(({ file }) => !message.files.includes(file)),
                    );
                    scrollToLatest();
                  },
                  onFailed: () => returnText(text),
                });
              }}
            />
          )}
        </View>
      </KeyboardStickyView>
    </View>
  );
}
