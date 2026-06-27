import { useEffect, useRef, useState } from "react";
import {
  clientTools,
  createChatClientOptions,
  type ChatClientState,
  type UIMessage,
} from "@tanstack/ai-client";
import type { ContentPart } from "@tanstack/ai/client";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import { ArrowUp, ImagePlus, Trash2, X } from "lucide-react";

import AppHeader from "#/components/AppHeader.tsx";
import MarkdownContent from "#/components/MarkdownContent.tsx";
import ReasoningPanel from "#/components/ReasoningPanel.tsx";
import { chatPersistence } from "#/lib/ai/chat-persistence.ts";
import {
  getAssistantActivityPhase,
  getAssistantActivitySnapshot,
  shouldShowAssistantActivity,
} from "#/lib/ai/chat-reasoning.ts";
import {
  CHAT_IMAGE_ACCEPT,
  ChatImageError,
  imagePartToSrc,
  isImagePart,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  readImageFileAsContentPart,
} from "#/lib/ai/chat-images.ts";
import { ontologyToolDefinitions } from "#/lib/ai/tools/definitions.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Message, MessageContent } from "@/components/ui/message";
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from "@/components/ui/message-scroller";

const CHAT_ID = "ontology";

const chatOptions = createChatClientOptions({
  id: CHAT_ID,
  connection: fetchServerSentEvents("/api/chat"),
  tools: clientTools(...ontologyToolDefinitions),
  persistence: chatPersistence,
});

type PendingImageAttachment = {
  id: string;
  previewUrl: string;
  part: ContentPart;
};

function formatPayload(value: unknown) {
  return JSON.stringify(value, null, 2);
}

type MessageVisibilityContext = {
  index: number;
  messageCount: number;
  status: ChatClientState;
};

function isLiveAssistantTurn(message: UIMessage, context: MessageVisibilityContext) {
  return (
    message.role === "assistant" &&
    context.index === context.messageCount - 1 &&
    (context.status === "submitted" || context.status === "streaming")
  );
}

function messageHasVisibleContent(message: UIMessage, context: MessageVisibilityContext) {
  if (message.role === "assistant") {
    const snapshot = getAssistantActivitySnapshot(message);
    if (
      shouldShowAssistantActivity({
        message,
        snapshot,
        isLiveTurn: isLiveAssistantTurn(message, context),
        status: context.status,
      })
    ) {
      return true;
    }
  }

  return message.parts.some((part) => {
    if (part.type === "text") {
      return part.content.trim().length > 0;
    }

    if (part.type === "image") {
      return isImagePart(part);
    }

    if (part.type === "tool-call") {
      return part.state === "approval-requested" && part.approval != null;
    }

    return false;
  });
}

type ChatMessageRowProps = {
  message: UIMessage;
  status: ChatClientState;
  isLiveTurn: boolean;
  reasoningExpanded: boolean;
  onReasoningExpandedChange: (expanded: boolean) => void;
  onToolApproval: (args: { id: string; approved: boolean }) => void;
};

function ChatMessageRow({
  message,
  status,
  isLiveTurn,
  reasoningExpanded,
  onReasoningExpandedChange,
  onToolApproval,
}: ChatMessageRowProps) {
  const isUser = message.role === "user";
  const activitySnapshot = getAssistantActivitySnapshot(message);
  const showActivity =
    message.role === "assistant" &&
    shouldShowAssistantActivity({
      message,
      snapshot: activitySnapshot,
      isLiveTurn,
      status,
    });
  const activityPhase = getAssistantActivityPhase({
    snapshot: activitySnapshot,
    isLiveTurn,
    status,
  });

  return (
    <Message align={isUser ? "end" : "start"}>
      <MessageContent>
        {showActivity ? (
          <ReasoningPanel
            snapshot={activitySnapshot}
            phase={activityPhase}
            expanded={reasoningExpanded}
            onExpandedChange={onReasoningExpandedChange}
          />
        ) : null}

        {message.parts.map((part, index) => {
          if (part.type === "thinking" || part.type === "tool-result") {
            return null;
          }

          if (part.type === "text") {
            if (!part.content.trim()) {
              return null;
            }

            return (
              <Bubble key={index} variant={isUser ? "default" : "ghost"}>
                <BubbleContent>
                  <MarkdownContent content={part.content} variant={isUser ? "user" : "assistant"} />
                </BubbleContent>
              </Bubble>
            );
          }

          if (part.type === "image" && isImagePart(part)) {
            return (
              <div
                key={index}
                className={`overflow-hidden rounded-2xl border ${
                  isUser ? "border-primary/20" : "border-border"
                }`}
              >
                <img
                  src={imagePartToSrc(part)}
                  alt="Uploaded image"
                  className="max-h-80 max-w-full object-contain"
                />
              </div>
            );
          }

          if (part.type === "tool-call") {
            const needsApproval = part.state === "approval-requested" && part.approval != null;

            if (!needsApproval) {
              return null;
            }

            return (
              <Card key={part.id} className="w-full max-w-[90%]">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    Approve {part.name.replaceAll("_", " ")}?
                  </CardTitle>
                </CardHeader>
                {part.input ? (
                  <CardContent className="pt-0">
                    <pre className="m-0 max-h-40 overflow-auto whitespace-pre-wrap rounded-xl bg-muted p-3 text-[11px] text-muted-foreground">
                      {formatPayload(part.input)}
                    </pre>
                  </CardContent>
                ) : null}
                <CardFooter className="gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => {
                      onToolApproval({
                        id: part.approval!.id,
                        approved: true,
                      });
                    }}
                  >
                    Approve
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      onToolApproval({
                        id: part.approval!.id,
                        approved: false,
                      });
                    }}
                  >
                    Deny
                  </Button>
                </CardFooter>
              </Card>
            );
          }

          return null;
        })}
      </MessageContent>
    </Message>
  );
}

export default function Chat() {
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<Array<PendingImageAttachment>>([]);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [reasoningExpandedByMessageId, setReasoningExpandedByMessageId] = useState<
    Record<string, boolean>
  >({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pendingImagesRef = useRef(pendingImages);
  pendingImagesRef.current = pendingImages;

  const { messages, sendMessage, isLoading, status, error, addToolApprovalResponse, clear } =
    useChat(chatOptions);

  const canSend = (input.trim().length > 0 || pendingImages.length > 0) && !isLoading;
  const isBusy = status === "submitted" || status === "streaming";

  useEffect(() => {
    return () => {
      for (const attachment of pendingImagesRef.current) {
        URL.revokeObjectURL(attachment.previewUrl);
      }
    };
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
    const files = Array.from(event.target.files ?? []);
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

    const nextAttachments: Array<PendingImageAttachment> = [];

    for (const file of selectedFiles) {
      try {
        const part = await readImageFileAsContentPart(file);
        if (part.type !== "image") {
          continue;
        }

        nextAttachments.push({
          id: crypto.randomUUID(),
          previewUrl: URL.createObjectURL(file),
          part,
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

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!canSend) return;

    const content: Array<ContentPart> = [];
    if (text) {
      content.push({ type: "text", content: text });
    }
    content.push(...pendingImages.map((attachment) => attachment.part));

    if (content.length === 1 && content[0]?.type === "text") {
      void sendMessage(text);
    } else {
      void sendMessage({ content });
    }

    for (const attachment of pendingImages) {
      URL.revokeObjectURL(attachment.previewUrl);
    }

    setInput("");
    setPendingImages([]);
    setAttachmentError(null);
  };

  return (
    <div className="flex h-dvh flex-col bg-background">
      <AppHeader />

      <div className="relative min-h-0 flex-1">
        <MessageScrollerProvider autoScroll>
          <MessageScroller className="h-full">
            <MessageScrollerViewport>
              <MessageScrollerContent
                aria-busy={isBusy}
                className="mx-auto max-w-2xl gap-4 px-4 py-6"
              >
                {messages.length === 0 ? (
                  <p className="m-0 text-center text-sm text-muted-foreground">
                    Ask about the schema, request new entities and links, or attach an image.
                  </p>
                ) : (
                  messages.map((message, index) => {
                    const visibilityContext: MessageVisibilityContext = {
                      index,
                      messageCount: messages.length,
                      status,
                    };

                    if (!messageHasVisibleContent(message, visibilityContext)) {
                      return null;
                    }

                    const isLiveTurn = isLiveAssistantTurn(message, visibilityContext);
                    const defaultReasoningExpanded = false;

                    return (
                      <MessageScrollerItem
                        key={message.id}
                        messageId={message.id}
                        scrollAnchor={message.role === "user"}
                      >
                        <ChatMessageRow
                          message={message}
                          status={status}
                          isLiveTurn={isLiveTurn}
                          reasoningExpanded={
                            reasoningExpandedByMessageId[message.id] ?? defaultReasoningExpanded
                          }
                          onReasoningExpandedChange={(expanded) => {
                            setReasoningExpandedByMessageId((current) => ({
                              ...current,
                              [message.id]: expanded,
                            }));
                          }}
                          onToolApproval={(args) => {
                            void addToolApprovalResponse(args);
                          }}
                        />
                      </MessageScrollerItem>
                    );
                  })
                )}
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton />
          </MessageScroller>
        </MessageScrollerProvider>
      </div>

      {error ? (
        <div className="shrink-0 px-4 py-2">
          <Alert variant="destructive">
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-border bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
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

          <div className="flex items-center gap-2">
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
              onClick={clear}
              disabled={messages.length === 0 || isLoading}
              aria-label="Clear conversation"
              title="Clear conversation"
            >
              <Trash2 className="size-4" aria-hidden />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isLoading || pendingImages.length >= MAX_CHAT_IMAGES_PER_MESSAGE}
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
              placeholder="Message ontology…"
              disabled={isLoading}
              className="flex-1"
            />
            <Button type="submit" size="icon" disabled={!canSend} aria-label="Send message">
              <ArrowUp className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      </form>
    </div>
  );
}
