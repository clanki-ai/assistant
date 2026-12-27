import { Link, useNavigate } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ChevronLeft } from "lucide-react";
// oxlint-disable-next-line no-restricted-imports -- the React Compiler leaves `Chat` alone (see there)
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

import {
  answerQuestion,
  changeChatModel,
  chatQuery,
  findOpenQuestion,
  reloadChat,
  getAssistantActivity,
  isRunning as isChatRunning,
  sendMessage,
  SETUP_ERRORS,
  stopChat,
} from "@clanki/client/data/chats";
import type { ClientError } from "@clanki/client/errors";
import { useMutation, useQuery } from "@clanki/client/react";
import { type Approvals, isApprovalVisible, useApprovals } from "@clanki/client/approvals";
import { getOfferedServer } from "@clanki/client/server-offer";
import { describeAnswerError } from "@clanki/client/limits";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { getStartedTask } from "@clanki/client/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { PageBar } from "#/components/Page.tsx";
import { ToolApprovalCard } from "#/components/tool-approval/ToolApprovalCard.tsx";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import type { Chat as ChatData, ChatMessage, ChatPart } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { Button, buttonVariants } from "@/components/ui/button";

import { ChatComposer } from "./ChatComposer.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { ChatModelPicker, NewChatModelPicker } from "./ModelPicker.tsx";
import { ReasoningPanel } from "./ReasoningPanel.tsx";
import { ServerOfferCard } from "./ServerOfferCard.tsx";
import { TaskBrief, TaskCard, TaskReportNote } from "./TaskCard.tsx";

const SCROLL_END_THRESHOLD = 80;

function isVisiblePart(part: ChatPart) {
  switch (part.type) {
    case "text":
      return part.text.trim().length > 0;
    case "image":
    case "question":
    case "report":
      return true;
    case "tool-call":
      return (
        isApprovalVisible(part) || getOfferedServer(part) !== null || getStartedTask(part) !== null
      );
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
      error={
        error && "resetsAt" in error ? describeAnswerError(error, formatEntityDate) : error?.message
      }
      action={
        error && "code" in error && SETUP_ERRORS.has(error.code) ? (
          <Link to="." search={{ settings: "providers" }} className="touch-target">
            Open settings
          </Link>
        ) : null
      }
    />
  );
}

type ChatMessageRowProps = {
  chat: ChatData;
  message: ChatMessage;
  isLatest: boolean;
  reasoningExpanded: boolean;
  onReasoningExpandedChange: (expanded: boolean) => void;
  approvals: Approvals;
};

function ChatMessageRow({
  chat,
  message,
  isLatest,
  reasoningExpanded,
  onReasoningExpandedChange,
  approvals,
}: ChatMessageRowProps) {
  const { id: chatId, parent } = chat;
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
            return message.role === "clanki" ? (
              // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
              <TaskBrief key={index} text={part.text} />
            ) : (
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
          case "question":
            return <QuestionCard key={part.id} chatId={chatId} part={part} />;
          case "report":
            return <TaskReportNote key={part.taskId} report={part} />;
          case "tool-call": {
            const started = getStartedTask(part);
            if (started !== null) {
              return <TaskCard key={part.id} chatId={chatId} callId={part.id} title={started} />;
            }
            const offered = getOfferedServer(part);
            return offered === null ? (
              <ToolApprovalCard key={part.id} call={part} approvals={approvals} />
            ) : (
              <ServerOfferCard
                key={part.id}
                chatId={chatId}
                offered={offered}
                isLatest={isLatest && message.status !== "running"}
              />
            );
          }
          default:
            return null;
        }
      })}

      {message.status === "stopped" ? (
        <p className="m-0 px-4 text-xs text-muted-foreground">
          {parent ? "This answer was stopped." : "You stopped this answer."}
        </p>
      ) : null}
      <AnswerError title="Could not finish the answer" error={message.error} />
    </article>
  );
}

const NO_MESSAGES: readonly ChatMessage[] = [];

export function Chat({ chatId }: { chatId?: string }) {
  const [expandedReasoning, setExpandedReasoning] = useState<Record<number, boolean>>({});
  const [newChatChoice, setNewChatChoice] = useState<ModelChoice | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);

  const visibleArea = useVisibleArea();
  const navigate = useNavigate();
  const { data: chat, error: loadError } = useQuery(chatId ? chatQuery(chatId) : null);
  const isRunning = chat !== undefined && isChatRunning(chat);
  const messages = chat?.messages ?? NO_MESSAGES;
  const hasMessages = messages.length > 0;

  const send = useMutation(sendMessage);
  const reload = useMutation(reloadChat);
  const approvals = useApprovals(chat, () => {
    if (chatId) {
      reload.run(chatId);
    }
  });
  const openQuestion = chat && findOpenQuestion(chat);
  const answer = useMutation(answerQuestion);
  const stop = useMutation(stopChat);
  const changeModel = useMutation(changeChatModel);

  // The React Compiler leaves this component alone (see below), and the virtualizer needs stable functions.
  const getItemKey = useCallback((index: number) => messages[index]?.id ?? index, [messages]);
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
    if (hasMessages) {
      virtualizer.scrollToEnd();
    }
  }, [hasMessages, virtualizer]);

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
      <ErrorAlert title="Could not send your answer" error={answer.error} />
      <ErrorAlert title="Could not stop the answer" error={stop.error} />
      <ErrorAlert title="Could not change the model" error={changeModel.error} />
      <ChatComposer
        modelPicker={
          chat ? (
            <ChatModelPicker
              chat={chat}
              onChoose={(model) => changeModel.run({ chatId: chat.id, model })}
            />
          ) : chatId ? null : (
            <NewChatModelPicker choice={newChatChoice} onChoose={setNewChatChoice} />
          )
        }
        isRunning={isRunning}
        isAsking={openQuestion !== undefined}
        isSending={send.isPending || answer.isPending}
        isStopping={stop.isPending}
        onSend={(message, onSent) => {
          stop.reset();
          answer.reset();
          if (chatId && openQuestion) {
            answer.run(
              {
                chatId,
                questionId: openQuestion.id,
                reply: { type: "message", text: message.text },
              },
              { onSuccess: onSent, onError: () => reload.run(chatId) },
            );
            return;
          }
          send.run(
            { chatId, message, modelChoice: newChatChoice ?? undefined },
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
        {chat?.parent ? (
          <Link
            to="/chats/$chatId"
            params={{ chatId: chat.parent.id }}
            aria-label={`Back to ${chat.parent.title}`}
            title={`Back to ${chat.parent.title}`}
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <ChevronLeft aria-hidden />
          </Link>
        ) : null}
        <h1 className="m-0 truncate text-sm font-medium">
          {chatId ? (chat?.title ?? "") : "New chat"}
        </h1>
        {chat?.parent ? (
          <span className="shrink-0 text-xs text-muted-foreground">Background task</span>
        ) : null}
      </PageBar>

      {chatId ? (
        <>
          <div className="relative min-h-0 flex-1">
            <div ref={parentRef} className="h-full overflow-y-auto">
              <div className="mx-auto max-w-2xl px-4 py-6">
                {chat ? (
                  <div ref={virtualizer.containerRef} className="relative w-full">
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
                              chat={chat}
                              message={message}
                              isLatest={virtualItem.index === messages.length - 1}
                              reasoningExpanded={expandedReasoning[message.id] ?? false}
                              onReasoningExpandedChange={(expanded) => {
                                setExpandedReasoning((current) => ({
                                  ...current,
                                  [message.id]: expanded,
                                }));
                              }}
                              approvals={approvals}
                            />
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                ) : null}
              </div>
            </div>

            {!isAtEnd && hasMessages ? (
              <Button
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
          <div className="mx-auto flex min-h-full max-w-2xl flex-col justify-center gap-6 px-4 pb-12">
            <h2 className="m-0 text-center text-2xl font-medium">What can I do for you?</h2>
            {composer}
          </div>
        </div>
      )}
    </div>
  );
}
