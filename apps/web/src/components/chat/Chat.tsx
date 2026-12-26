import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ArrowUp, ImagePlus, Square, X } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { PageBar } from "#/components/Page.tsx";
import { ToolApprovalCard } from "#/components/tool-approval/ToolApprovalCard.tsx";
import { chatPath, createChat, decideToolCall, sendMessage, stopChat } from "#/lib/api/chats.ts";
import { ApiError } from "#/lib/api/client.ts";
import { getAssistantActivity } from "#/lib/chats/activity.ts";
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageError,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  readChatImage,
} from "@clanki/contracts/chats/images";
import type { ChatMessage, ChatPart, UserMessageInput } from "@clanki/contracts/chats/types";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

import { ReasoningPanel } from "./ReasoningPanel.tsx";
import { showChat, useChat } from "./use-chat.ts";

const SCROLL_END_THRESHOLD = 80;

/** What the user can fix in the settings. The first two are of `AiErrorCode`. */
const PROVIDER_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

type PendingImage = {
  id: string;
  previewUrl: string;
  image: UserMessageInput["images"][number];
};

function isVisiblePart(part: ChatPart) {
  switch (part.type) {
    case "text":
      return part.text.trim().length > 0;
    case "image":
      return true;
    case "tool-call":
      return part.state === "waiting";
    default:
      return false;
  }
}

function hasVisibleContent(message: ChatMessage) {
  return (
    message.parts.some(isVisiblePart) ||
    message.error !== null ||
    getAssistantActivity(message) !== null
  );
}

function estimateMessageSize(message: ChatMessage) {
  if (!hasVisibleContent(message)) {
    return 0;
  }
  const activity = getAssistantActivity(message);
  return (
    72 +
    message.parts.filter(({ type }) => type === "image").length * 220 +
    (activity ? 28 + activity.toolCalls.length * 16 : 0)
  );
}

function ErrorAlert({ code, message }: { code: string; message: string }) {
  return (
    <Alert variant="destructive">
      <AlertDescription>
        {message}
        {PROVIDER_ERRORS.has(code) ? (
          <>
            {" "}
            <Link to="." search={{ settings: "providers" }} className="touch-target">
              Open settings
            </Link>
          </>
        ) : null}
      </AlertDescription>
    </Alert>
  );
}

type ChatMessageRowProps = {
  chatId: string;
  message: ChatMessage;
  reasoningExpanded: boolean;
  onReasoningExpandedChange: (expanded: boolean) => void;
  isDeciding: boolean;
  onDecide: (callId: string, approved: boolean) => void;
};

function ChatMessageRow({
  chatId,
  message,
  reasoningExpanded,
  onReasoningExpandedChange,
  isDeciding,
  onDecide,
}: ChatMessageRowProps) {
  const activity = getAssistantActivity(message);
  const isUser = message.role === "user";

  return (
    <article className={`flex flex-col gap-1 ${isUser ? "items-end" : "items-start"}`}>
      {activity ? (
        <ReasoningPanel
          activity={activity}
          expanded={reasoningExpanded}
          onExpandedChange={onReasoningExpandedChange}
        />
      ) : null}

      {message.parts.filter(isVisiblePart).map((part, index) => {
        switch (part.type) {
          case "text":
            return (
              <div
                // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
                key={index}
                className={`rounded-2xl py-2.5 text-sm leading-relaxed ${
                  isUser
                    ? "max-w-[90%] bg-primary px-4 text-primary-foreground"
                    : "max-w-full px-1 text-foreground md:max-w-[90%] md:px-4"
                }`}
              >
                <MarkdownContent content={part.text} variant={isUser ? "user" : "assistant"} />
              </div>
            );
          case "image":
            return (
              <div key={part.id} className="overflow-hidden rounded-2xl border border-primary/20">
                <img
                  src={`${chatPath(chatId)}/images/${part.id}`}
                  alt="Attachment"
                  className="max-h-80 max-w-full object-contain"
                />
              </div>
            );
          case "tool-call":
            return (
              <ToolApprovalCard
                key={part.id}
                call={part}
                disabled={isDeciding}
                onDecide={(approved) => onDecide(part.id, approved)}
              />
            );
          default:
            return null;
        }
      })}

      {message.status === "stopped" ? (
        <p className="m-0 px-4 text-xs text-muted-foreground">You stopped this answer.</p>
      ) : null}
      {message.error ? <ErrorAlert {...message.error} /> : null}
    </article>
  );
}

const NO_MESSAGES: ChatMessage[] = [];

/** One chat, or the start of a new one without `chatId`. */
export function Chat({ chatId }: { chatId?: string }) {
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<PendingImage[]>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [didInitialScroll, setDidInitialScroll] = useState(false);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<number, boolean>>({});
  const parentRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingImagesRef = useRef(pendingImages);
  pendingImagesRef.current = pendingImages;

  const visibleArea = useVisibleArea();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const { chat, error: loadError, isRunning } = useChat(chatId);
  const messages = chat?.messages ?? NO_MESSAGES;

  const send = useMutation({
    mutationFn: (message: UserMessageInput) =>
      chatId ? sendMessage(chatId, message) : createChat(message),
    onSuccess: async (sent) => {
      for (const { previewUrl } of pendingImages) {
        URL.revokeObjectURL(previewUrl);
      }
      setInput("");
      setPendingImages([]);
      await showChat(queryClient, sent);
      if (!chatId) {
        await navigate({ to: "/chats/$chatId", params: { chatId: sent.id } });
      }
    },
  });
  const decide = useMutation({
    mutationFn: ({ callId, approved }: { callId: string; approved: boolean }) =>
      decideToolCall(chatId ?? "", callId, approved),
  });
  const stop = useMutation({ mutationFn: () => stopChat(chatId ?? "") });
  const error = send.error ?? decide.error ?? stop.error ?? loadError;

  const isBusy = isRunning || send.isPending;
  const canSend = (input.trim().length > 0 || pendingImages.length > 0) && !isBusy;

  // The React Compiler leaves this component alone (see below), and the virtualizer needs stable functions.
  // oxlint-disable-next-line clanki/no-manual-memo -- see above
  const getItemKey = useCallback((index: number) => messages[index]?.id ?? index, [messages]);
  // oxlint-disable-next-line clanki/no-manual-memo -- see above
  const estimateSize = useCallback(
    (index: number) => {
      const message = messages[index];
      return message ? estimateMessageSize(message) : 0;
    },
    [messages],
  );

  // oxlint-disable-next-line react/incompatible-library -- React Compiler leaves this component as it is, which is right here
  const virtualizer = useVirtualizer({
    count: messages.length,
    getScrollElement: () => parentRef.current,
    estimateSize,
    getItemKey,
    anchorTo: "end",
    followOnAppend: true,
    scrollEndThreshold: SCROLL_END_THRESHOLD,
    overscan: 6,
    directDomUpdates: true,
  });

  const virtualItems = virtualizer.getVirtualItems();
  const isAtEnd = virtualizer.isAtEnd(SCROLL_END_THRESHOLD);

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- frees the image previews on unmount
  useEffect(
    () => () => {
      for (const attachment of pendingImagesRef.current) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    },
    [],
  );

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- scrolls the virtualizer once its first messages are measured
  useLayoutEffect(() => {
    if (didInitialScroll || messages.length === 0) {
      return;
    }

    virtualizer.scrollToEnd();
    setDidInitialScroll(true);
  }, [didInitialScroll, messages.length, virtualizer]);

  // An on-screen keyboard takes space from the end, where the newest message is.
  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- keeps the end in view when the list shrinks
  useEffect(() => {
    const list = parentRef.current;
    let height = list?.clientHeight ?? 0;
    const observer = new ResizeObserver(() => {
      if (!list) {
        return;
      }
      const wasAtEnd = list.scrollHeight - list.scrollTop - height <= SCROLL_END_THRESHOLD;
      height = list.clientHeight;
      if (wasAtEnd) {
        list.scrollTo({ top: list.scrollHeight });
      }
    });
    if (list) {
      observer.observe(list);
    }
    return () => observer.disconnect();
  }, []);

  const removePendingImage = (id: string) => {
    setPendingImages((current) => {
      const attachment = current.find((item) => item.id === id);
      if (attachment) {
        URL.revokeObjectURL(attachment.previewUrl);
      }

      return current.filter((item) => item.id !== id);
    });
  };

  const handleImageSelection = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = "";

    if (files.length === 0) {
      return;
    }

    const availableSlots = MAX_CHAT_IMAGES_PER_MESSAGE - pendingImages.length;
    if (availableSlots <= 0) {
      setAttachmentError(`You can attach up to ${MAX_CHAT_IMAGES_PER_MESSAGE} images per message.`);
      return;
    }

    const selectedFiles = files.slice(0, availableSlots);
    if (files.length > availableSlots) {
      setAttachmentError(`Only ${availableSlots} more image(s) can be added to this message.`);
    } else {
      setAttachmentError(null);
    }

    const nextAttachments: PendingImage[] = [];

    for (const file of selectedFiles) {
      try {
        const image = await readChatImage(file);

        nextAttachments.push({
          id: crypto.randomUUID(),
          previewUrl: URL.createObjectURL(file),
          image,
        });
      } catch (attachmentReadError) {
        setAttachmentError(
          attachmentReadError instanceof ChatImageError
            ? attachmentReadError.message
            : "Could not read the selected image.",
        );
      }
    }

    if (nextAttachments.length > 0) {
      setPendingImages((current) => [...current, ...nextAttachments]);
    }
  };

  const handleSubmit = (event: React.SubmitEvent) => {
    event.preventDefault();
    if (!canSend) {
      return;
    }

    setAttachmentError(null);
    decide.reset();
    stop.reset();
    send.mutate({ text: input.trim(), images: pendingImages.map(({ image }) => image) });
  };

  return (
    <div
      className="flex h-dvh flex-col"
      style={
        visibleArea
          ? { height: visibleArea.height, transform: `translateY(${visibleArea.top}px)` }
          : undefined
      }
    >
      <PageBar>
        <h1 className="m-0 truncate text-sm font-medium">
          {chatId ? (chat?.title ?? "") : "New chat"}
        </h1>
      </PageBar>

      <div className="relative min-h-0 flex-1">
        <div ref={parentRef} className="h-full overflow-y-auto">
          <div className="mx-auto max-w-2xl px-4 py-6">
            {chatId && chat ? (
              <div
                ref={virtualizer.containerRef}
                className="relative w-full"
                style={{ height: `${virtualizer.getTotalSize()}px` }}
              >
                {virtualItems.map((virtualItem) => {
                  const message = messages[virtualItem.index];
                  if (!message) {
                    return null;
                  }
                  const isVisible = hasVisibleContent(message);

                  return (
                    <div
                      key={virtualItem.key}
                      ref={virtualizer.measureElement}
                      data-index={virtualItem.index}
                      className={`absolute top-0 left-0 w-full ${isVisible ? "pb-4" : ""}`}
                      aria-hidden={!isVisible}
                    >
                      {isVisible ? (
                        <ChatMessageRow
                          chatId={chatId}
                          message={message}
                          reasoningExpanded={expandedReasoning[message.id] ?? false}
                          onReasoningExpandedChange={(expanded) => {
                            setExpandedReasoning((current) => ({
                              ...current,
                              [message.id]: expanded,
                            }));
                          }}
                          isDeciding={decide.isPending}
                          onDecide={(callId, approved) => decide.mutate({ callId, approved })}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            {chatId ? null : (
              <p className="m-0 text-center text-sm text-muted-foreground">
                Ask about the schema, request new entities and links, or attach an image.
              </p>
            )}
          </div>
        </div>

        {!isAtEnd && messages.length > 0 ? (
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 shadow-md"
            onClick={() => virtualizer.scrollToEnd()}
          >
            <ArrowDown className="size-4" aria-hidden />
            Latest
          </Button>
        ) : null}
      </div>

      {error ? (
        <div className="shrink-0 px-4 py-2">
          <div className="mx-auto max-w-2xl">
            <ErrorAlert
              code={error instanceof ApiError ? error.code : "failed"}
              message={error.message}
            />
          </div>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-border bg-background px-4 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] md:pt-4 md:pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex max-w-2xl flex-col gap-2">
          {attachmentError ? (
            <Alert variant="destructive">
              <AlertDescription>{attachmentError}</AlertDescription>
            </Alert>
          ) : null}

          {pendingImages.length > 0 ? (
            <div className="flex flex-wrap gap-2">
              {pendingImages.map((attachment) => (
                <div
                  key={attachment.id}
                  className="relative overflow-hidden rounded-xl border border-border"
                >
                  <img
                    src={attachment.previewUrl}
                    alt="Pending upload"
                    className="size-20 object-cover"
                  />
                  <Button
                    type="button"
                    size="icon-xs"
                    variant="secondary"
                    className="absolute top-1 right-1"
                    aria-label="Remove image"
                    onClick={() => removePendingImage(attachment.id)}
                  >
                    <X className="size-3" aria-hidden />
                  </Button>
                </div>
              ))}
            </div>
          ) : null}

          <div className="flex items-center gap-2 pointer-coarse:-ml-2.5">
            <input
              ref={fileInputRef}
              type="file"
              accept={CHAT_IMAGE_ACCEPT}
              multiple
              className="sr-only"
              onChange={(event) => {
                void handleImageSelection(event);
              }}
            />
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isBusy || pendingImages.length >= MAX_CHAT_IMAGES_PER_MESSAGE}
              aria-label="Attach image"
              title="Attach image"
              onClick={() => fileInputRef.current?.click()}
            >
              <ImagePlus className="size-4" aria-hidden />
            </Button>
            <Input
              type="text"
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Message Clanki…"
              enterKeyHint="send"
              disabled={isBusy}
              className="flex-1"
            />
            {isRunning ? (
              <Button
                type="button"
                size="icon"
                disabled={stop.isPending}
                onClick={() => stop.mutate()}
                aria-label="Stop"
                title="Stop"
              >
                <Square className="size-3.5 fill-current" aria-hidden />
              </Button>
            ) : (
              <Button type="submit" size="icon" disabled={!canSend} aria-label="Send message">
                <ArrowUp className="size-4" aria-hidden />
              </Button>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}
