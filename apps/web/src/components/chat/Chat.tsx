import { Link, useNavigate } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown } from "lucide-react";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  chatQuery,
  decideToolCall,
  isRunning as isChatRunning,
  sendMessage,
  stopChat,
} from "@clanki/client/data/chats";
import type { ClientError } from "@clanki/client/errors";
import { useMutation, useQuery } from "@clanki/client/react";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { PageBar } from "#/components/Page.tsx";
import { ToolApprovalCard } from "#/components/tool-approval/ToolApprovalCard.tsx";
import { getAssistantActivity } from "#/lib/chats/activity.ts";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import type { ChatMessage, ChatPart } from "@clanki/contracts/chats/types";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { Button } from "@/components/ui/button";

import { ChatComposer } from "./ChatComposer.tsx";
import { ReasoningPanel } from "./ReasoningPanel.tsx";

const SCROLL_END_THRESHOLD = 80;

/** What the user can fix in the settings. The first two are of `SignInRequired` and `ProviderUnavailable`. */
const PROVIDER_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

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

function AnswerError({
  title,
  error,
}: {
  title: string;
  error: ClientError | ChatMessage["error"];
}) {
  return (
    <ErrorAlert
      title={title}
      error={error?.message}
      action={
        error && "code" in error && PROVIDER_ERRORS.has(error.code) ? (
          <Link to="." search={{ settings: "providers" }} className="touch-target">
            Open settings
          </Link>
        ) : null
      }
    />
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
                  src={buildPath(chatImageApi.path, { chatId, imageId: part.id })}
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
      <AnswerError title="Could not finish the answer" error={message.error} />
    </article>
  );
}

const NO_MESSAGES: readonly ChatMessage[] = [];

/** One chat, or the start of a new one without `chatId`. */
export function Chat({ chatId }: { chatId?: string }) {
  const [didInitialScroll, setDidInitialScroll] = useState(false);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<number, boolean>>({});
  const parentRef = useRef<HTMLDivElement>(null);

  const visibleArea = useVisibleArea();
  const navigate = useNavigate();
  const { data: chat, error: loadError } = useQuery(chatId ? chatQuery(chatId) : null);
  const isRunning = chat !== undefined && isChatRunning(chat);
  const messages = chat?.messages ?? NO_MESSAGES;

  const send = useMutation(sendMessage);
  const decide = useMutation(decideToolCall);
  const stop = useMutation(stopChat);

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

  const composer = (
    <div className="flex flex-col gap-2">
      <ErrorAlert
        title={chat ? "Could not refresh the chat" : "Could not load the chat"}
        error={loadError}
      />
      <AnswerError title="Could not send the message" error={send.error} />
      <AnswerError title="Could not save your decision" error={decide.error} />
      <ErrorAlert title="Could not stop the answer" error={stop.error} />
      <ChatComposer
        providerName={chatId ? (chat?.provider ?? null) : undefined}
        isRunning={isRunning}
        isSending={send.isPending}
        isStopping={stop.isPending}
        onSend={(message, onSent) => {
          decide.reset();
          stop.reset();
          send.run(
            { chatId, message },
            {
              onSuccess: (sent) => {
                onSent();
                if (!chatId) {
                  void navigate({ to: "/chats/$chatId", params: { chatId: sent.id } });
                }
              },
            },
          );
        }}
        onStop={() => {
          if (chatId) {
            stop.run(chatId);
          }
        }}
      />
    </div>
  );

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

      {chatId ? (
        <>
          <div className="relative min-h-0 flex-1">
            <div ref={parentRef} className="h-full overflow-y-auto">
              <div className="mx-auto max-w-2xl px-4 py-6">
                {chat ? (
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
                              onDecide={(callId, approved) =>
                                decide.run({ chatId, callId, approved })
                              }
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>

            {!isAtEnd && messages.length > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="secondary"
                className="absolute bottom-4 z-10 left-1/2 -translate-x-1/2 shadow-md"
                onClick={() => virtualizer.scrollToEnd()}
              >
                <ArrowDown className="size-4" aria-hidden />
                Latest
              </Button>
            ) : null}
          </div>

          <div className="relative shrink-0 pb-[max(1rem,env(safe-area-inset-bottom))] before:pointer-events-none before:absolute before:inset-x-0 before:bottom-full before:h-6 before:bg-linear-to-t before:from-background before:to-transparent">
            <div className="mx-auto max-w-2xl px-4">{composer}</div>
          </div>
        </>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* The space at the end is as high as the bar at the top, for the middle of the screen. */}
          <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-6 px-4 pb-12">
            <h2 className="m-0 text-center text-2xl font-medium">What can I do for you?</h2>
            {composer}
          </div>
        </div>
      )}
    </div>
  );
}
