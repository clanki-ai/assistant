import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  clientTools,
  createChatClientOptions,
  type ChatClientState,
  type UIMessage,
} from "@tanstack/ai-client";
import { fetchServerSentEvents, useChat } from "@tanstack/ai-react";
import { ArrowDown, ArrowUp, Trash2 } from "lucide-react";
import { usePostHog } from "posthog-js/react";

import AppHeader from "#/components/AppHeader.tsx";
import MarkdownContent from "#/components/MarkdownContent.tsx";
import { chatPersistence } from "#/lib/ai/chat-persistence.ts";
import { ontologyToolDefinitions } from "#/lib/ai/tools/definitions.ts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";

const CHAT_ID = "ontology";
const SCROLL_END_THRESHOLD = 80;

const messageBubbleClassName = "max-w-[90%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed";

const chatOptions = createChatClientOptions({
  id: CHAT_ID,
  connection: fetchServerSentEvents("/api/chat"),
  tools: clientTools(...ontologyToolDefinitions),
  persistence: chatPersistence,
});

function formatPayload(value: unknown) {
  return JSON.stringify(value, null, 2);
}

function messageHasVisibleContent(message: UIMessage) {
  return message.parts.some((part) => {
    if (part.type === "text") {
      return part.content.trim().length > 0;
    }

    if (part.type === "tool-call") {
      return part.state === "approval-requested" && part.approval != null;
    }

    return false;
  });
}

function estimateMessageSize(message: UIMessage) {
  return messageHasVisibleContent(message) ? 72 : 0;
}

type ChatMessageRowProps = {
  message: UIMessage;
  onToolApproval: (args: { id: string; approved: boolean }) => void;
};

function shouldShowThinkingPlaceholder(messages: UIMessage[], status: ChatClientState) {
  if (status === "submitted") {
    return true;
  }

  if (status !== "streaming") {
    return false;
  }

  const lastMessage = messages.at(-1);
  return lastMessage?.role === "assistant" && !messageHasVisibleContent(lastMessage);
}

function ChatMessageRow({ message, onToolApproval }: ChatMessageRowProps) {
  const posthog = usePostHog();

  return (
    <article
      className={`flex flex-col gap-1 ${message.role === "user" ? "items-end" : "items-start"}`}
    >
      {message.parts.map((part, index) => {
        if (part.type === "thinking" || part.type === "tool-result") {
          return null;
        }

        if (part.type === "text") {
          if (!part.content.trim()) {
            return null;
          }

          const isUser = message.role === "user";

          return (
            <div
              key={index}
              className={`${messageBubbleClassName} ${
                isUser ? "bg-primary text-primary-foreground" : "text-foreground"
              }`}
            >
              <MarkdownContent content={part.content} variant={isUser ? "user" : "assistant"} />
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
                <CardTitle className="text-sm">Approve {part.name.replaceAll("_", " ")}?</CardTitle>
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
                    posthog.capture("tool_approved", { tool_name: part.name });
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
                    posthog.capture("tool_denied", { tool_name: part.name });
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
    </article>
  );
}

export default function Chat() {
  const [input, setInput] = useState("");
  const [didInitialScroll, setDidInitialScroll] = useState(false);
  const parentRef = useRef<HTMLDivElement>(null);
  const posthog = usePostHog();

  const { messages, sendMessage, isLoading, status, error, addToolApprovalResponse, clear } =
    useChat(chatOptions);

  const showThinkingPlaceholder = shouldShowThinkingPlaceholder(messages, status);

  const getItemKey = useCallback((index: number) => messages[index].id, [messages]);

  const estimateSize = useCallback(
    (index: number) => estimateMessageSize(messages[index]),
    [messages],
  );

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

  useLayoutEffect(() => {
    if (didInitialScroll || messages.length === 0) return;

    virtualizer.scrollToEnd();
    setDidInitialScroll(true);
  }, [didInitialScroll, messages.length, virtualizer]);

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const text = input.trim();
    if (!text || isLoading) return;

    posthog.capture("message_sent", {
      message_length: text.length,
      message_count: messages.length,
    });
    void sendMessage(text);
    setInput("");
  };

  return (
    <div className="flex h-dvh flex-col bg-background">
      <AppHeader />

      <div className="relative min-h-0 flex-1">
        <div ref={parentRef} className="h-full overflow-y-auto">
          <div className="mx-auto max-w-2xl px-4 py-6">
            {messages.length === 0 ? (
              <p className="m-0 text-center text-sm text-muted-foreground">
                Ask about the schema, or request new entities and links.
              </p>
            ) : (
              <div
                ref={virtualizer.containerRef}
                className="relative w-full"
                style={{ height: `${virtualizer.getTotalSize()}px` }}
              >
                {virtualItems.map((virtualItem) => {
                  const message = messages[virtualItem.index];

                  if (!messageHasVisibleContent(message)) {
                    return (
                      <div
                        key={virtualItem.key}
                        ref={virtualizer.measureElement}
                        data-index={virtualItem.index}
                        className="absolute top-0 left-0 w-full"
                        aria-hidden
                      />
                    );
                  }

                  return (
                    <div
                      key={virtualItem.key}
                      ref={virtualizer.measureElement}
                      data-index={virtualItem.index}
                      className="absolute top-0 left-0 w-full pb-4"
                    >
                      <ChatMessageRow
                        message={message}
                        onToolApproval={(args) => {
                          void addToolApprovalResponse(args);
                        }}
                      />
                    </div>
                  );
                })}
              </div>
            )}

            {showThinkingPlaceholder ? (
              <p
                role="status"
                className={`m-0 pt-2 text-muted-foreground ${messageBubbleClassName}`}
              >
                Thinking…
              </p>
            ) : null}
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
          <Alert variant="destructive">
            <AlertDescription>{error.message}</AlertDescription>
          </Alert>
        </div>
      ) : null}

      <form
        onSubmit={handleSubmit}
        className="shrink-0 border-t border-border bg-background px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
      >
        <div className="mx-auto flex max-w-2xl items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => {
              posthog.capture("conversation_cleared", { message_count: messages.length });
              clear();
            }}
            disabled={messages.length === 0 || isLoading}
            aria-label="Clear conversation"
            title="Clear conversation"
          >
            <Trash2 className="size-4" aria-hidden />
          </Button>
          <Input
            type="text"
            value={input}
            onChange={(event) => setInput(event.target.value)}
            placeholder="Message ontology…"
            disabled={isLoading}
            className="flex-1"
          />
          <Button
            type="submit"
            size="icon"
            disabled={!input.trim() || isLoading}
            aria-label="Send message"
          >
            <ArrowUp className="size-4" aria-hidden />
          </Button>
        </div>
      </form>
    </div>
  );
}
