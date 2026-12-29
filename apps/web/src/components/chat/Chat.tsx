import { Link } from "@tanstack/react-router";
import { useVirtualizer } from "@tanstack/react-virtual";
import { ArrowDown, ChevronLeft } from "lucide-react";
// oxlint-disable-next-line no-restricted-imports -- the React Compiler leaves `Chat` alone (see there)
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";

import {
  changeChatModel,
  chatQuery,
  chatTasksQuery,
  findWish,
  getText,
  reloadChat,
  getCurrentStep,
  getStepsTaken,
  isRequest,
  isRunning as isChatRunning,
  sendMessage,
  SETUP_ERRORS,
  stopChat,
  takeMessageBack,
} from "@clanki/client/data/chats";
import type { ClientError } from "@clanki/client/errors";
import { useMutation, useQuery } from "@clanki/client/react";
import { type Approvals, isApprovalVisible, useApprovals } from "@clanki/client/approvals";
import { getOfferedServer } from "@clanki/client/server-offer";
import { describeAnswerError } from "@clanki/client/limits";
import { formatEntityDate } from "#/lib/entities/display.ts";
import { getRequestingTasks } from "@clanki/client/tasks";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { MarkdownContent } from "#/components/MarkdownContent.tsx";
import { PageBar } from "#/components/Page.tsx";
import { ToolApprovalCard } from "#/components/tool-approval/ToolApprovalCard.tsx";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import { withoutSilence } from "@clanki/contracts/chats/silence";
import type { Chat as ChatData, ChatMessage, ChatPart } from "@clanki/contracts/chats/types";
import type { ModelChoice } from "@clanki/contracts/providers/model";
import { useVisibleArea } from "@/hooks/use-visible-area";
import { Button, buttonVariants } from "@/components/ui/button";

import { CurrentStep, StepsTaken } from "./AnswerSteps.tsx";
import { ChatComposer } from "./ChatComposer.tsx";
import { QuestionCard } from "./QuestionCard.tsx";
import { ChatModelPicker, NewChatModelPicker } from "./ModelPicker.tsx";
import { OngoingTasks } from "./OngoingTasks.tsx";
import { ServerOfferCard } from "./ServerOfferCard.tsx";
import { TaskBrief, TaskReportLine } from "./TaskMessages.tsx";
import { TaskRequests } from "./TaskRequests.tsx";

const SCROLL_END_THRESHOLD = 80;

function isVisiblePart(part: ChatPart) {
  switch (part.type) {
    case "text":
      return part.text.trim().length > 0;
    case "image":
    case "question":
    case "report":
    case "switch":
      return true;
    case "tool-call":
      return isApprovalVisible(part) || getOfferedServer(part) !== null;
    default:
      return false;
  }
}

function hasVisibleContent(message: ChatMessage) {
  return (
    message.parts.some(isVisiblePart) ||
    message.error !== null ||
    message.status === "stopped" ||
    getCurrentStep(message) !== null ||
    getStepsTaken(message).length > 0
  );
}

function estimateMessageSize(message: ChatMessage) {
  if (!hasVisibleContent(message)) {
    return 0;
  }
  return 72 + message.parts.filter(({ type }) => type === "image").length * 220;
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

function SwitchLine({ to }: { to: string }) {
  return (
    <p className="m-0 flex items-center gap-3 self-stretch py-2 text-xs text-muted-foreground before:h-px before:flex-1 before:bg-border after:h-px after:flex-1 after:bg-border">
      Switched to {to}
    </p>
  );
}

type ChatMessageRowProps = {
  chat: ChatData;
  message: ChatMessage;
  isLatest: boolean;
  approvals: Approvals;
  /** Null while it takes one back. */
  onTakeBack: ((message: ChatMessage) => void) | null;
};

function ChatMessageRow({ chat, message, isLatest, approvals, onTakeBack }: ChatMessageRowProps) {
  const { id: chatId, parentId } = chat;
  const step = getCurrentStep(message);
  const isUser = message.role === "user";
  const visibleParts = message.parts.filter(
    (part) => isVisiblePart(part) && (parentId === null || !isRequest(part)),
  );

  return (
    <article className={`flex flex-col gap-2 ${isUser ? "items-end" : "items-start"}`}>
      {visibleParts.map((part, index) => {
        switch (part.type) {
          case "text":
            return message.role === "clanki" ? (
              // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
              <TaskBrief key={index} text={part.text} />
            ) : (
              <div
                // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
                key={index}
                className={`rounded-2xl py-2.5 text-[0.9375rem] leading-relaxed ${
                  isUser
                    ? `max-w-[90%] bg-primary px-4 text-primary-foreground ${message.status === "waiting" ? "opacity-60" : ""}`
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
            return <TaskReportLine key={part.taskId} report={part} />;
          case "switch":
            return <SwitchLine key="switch" to={part.to} />;
          case "tool-call": {
            const offered = getOfferedServer(part);
            return offered === null ? (
              <ToolApprovalCard key={part.id} chatId={chatId} call={part} approvals={approvals} />
            ) : (
              <ServerOfferCard
                key={part.id}
                chatId={chatId}
                offered={offered}
                isLatest={isLatest}
                isAnswering={message.status === "running"}
              />
            );
          }
          default:
            return null;
        }
      })}

      {step === null ? null : <CurrentStep step={step} />}
      <StepsTaken message={message} />
      {isUser && message.status === "waiting" ? (
        <p className="m-0 flex items-center gap-1 pl-1 text-xs text-muted-foreground">
          Waiting
          <Button
            size="sm"
            variant="ghost"
            className="text-xs"
            disabled={onTakeBack === null}
            onClick={() => onTakeBack?.(message)}
          >
            Take back
          </Button>
        </p>
      ) : null}
      {message.status === "stopped" ? (
        <p className="m-0 px-4 text-xs text-muted-foreground">
          {parentId ? "This answer was stopped." : "You stopped this answer."}
        </p>
      ) : null}
      <AnswerError title="Could not finish the answer" error={message.error} />
    </article>
  );
}

const NO_MESSAGES: readonly ChatMessage[] = [];

export function Chat({ chatId }: { chatId: string | undefined }) {
  const [newChatChoice, setNewChatChoice] = useState<ModelChoice | null>(null);
  const [returned, setReturned] = useState<{ text: string } | null>(null);
  const parentRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);

  const visibleArea = useVisibleArea();
  const { data: chat, error: loadError } = useQuery(chatId ? chatQuery(chatId) : null);
  const isRunning = chat !== undefined && isChatRunning(chat);
  // Not as empty rows: the list would not notice that one shrinks, and go on offering "Latest".
  const messages = useMemo(() => withoutSilence(chat?.messages ?? NO_MESSAGES), [chat?.messages]);
  const hasMessages = messages.length > 0;

  const send = useMutation(sendMessage);
  const reload = useMutation(reloadChat);
  // `OngoingTasks` says so when these did not load.
  const { data: tasks } = useQuery(chat?.parentId === null ? chatTasksQuery(chat.id) : null);
  const approvals = useApprovals(chat, tasks, () => {
    if (chatId) {
      reload.run(chatId);
    }
  });
  const wish = chat ? findWish(chat) : null;
  const stop = useMutation(stopChat);
  const changeModel = useMutation(changeChatModel);
  // Not in the message, which is gone once this worked.
  const takeBack = useMutation(takeMessageBack);
  const handleTakeBack = (message: ChatMessage) => {
    if (chatId) {
      takeBack.run(
        { chatId, messageId: message.id },
        {
          onSuccess: () => setReturned({ text: getText(message) }),
          onError: () => reload.run(chatId),
        },
      );
    }
  };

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

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- keeps the end in view when the list or its content changes size
  useEffect(() => {
    const list = parentRef.current;
    const content = contentRef.current;
    if (!list || !content) {
      return () => {};
    }
    let isFollowing = true;
    let lastTop = list.scrollTop;
    const handleScroll = () => {
      const { scrollTop, scrollHeight, clientHeight } = list;
      if (scrollHeight - scrollTop - clientHeight <= SCROLL_END_THRESHOLD) {
        isFollowing = true;
      } else if (scrollTop < lastTop) {
        // Only the user goes back. The virtualizer goes forward, not always as far as the end.
        isFollowing = false;
      }
      lastTop = scrollTop;
    };
    // The virtualizer knows only the messages, and not what the tasks ask below them.
    const observer = new ResizeObserver(() => {
      if (isFollowing) {
        list.scrollTo({ top: list.scrollHeight });
      }
    });
    list.addEventListener("scroll", handleScroll, { passive: true });
    observer.observe(list);
    observer.observe(content);
    return () => {
      list.removeEventListener("scroll", handleScroll);
      observer.disconnect();
    };
  }, []);

  const showWish = () => {
    const index = messages.findIndex(({ id }) => id === wish?.messageId);
    virtualizer.scrollToIndex(index, { align: "end" });
  };

  const composer = (
    <div className="flex flex-col gap-2">
      <ErrorAlert
        title={chat ? "Could not refresh the chat" : "Could not load the chat"}
        error={loadError}
      />
      <AnswerError title="Could not send the message" error={send.error} />
      <ErrorAlert title="Could not stop the answer" error={stop.error} />
      <ErrorAlert title="Could not take the message back" error={takeBack.error} />
      <ErrorAlert title="Could not change the model" error={changeModel.error} />
      {chat?.parentId === null ? (
        <OngoingTasks threadId={chat.id} onShowRequests={() => virtualizer.scrollToEnd()} />
      ) : null}
      {wish === null ? null : (
        <div className="flex items-center gap-2 px-4 text-sm text-muted-foreground">
          <p className="m-0 min-w-0 flex-1">{wish.text}</p>
          {wish.messageId === null ? (
            <Link to="/" className={buttonVariants({ variant: "outline", size: "sm" })}>
              Go to the chat
            </Link>
          ) : (
            <Button size="sm" variant="outline" onClick={showWish}>
              Show
            </Button>
          )}
        </div>
      )}
      <ChatComposer
        returned={returned}
        modelPicker={
          chat ? (
            <ChatModelPicker
              chat={chat}
              onChoose={(choice) => changeModel.run({ chatId: chat.id, choice })}
            />
          ) : chatId ? null : (
            <NewChatModelPicker choice={newChatChoice} onChoose={setNewChatChoice} />
          )
        }
        isRunning={isRunning}
        isSending={send.isPending}
        isStopping={stop.isPending}
        onSend={(message, onSent) => {
          stop.reset();
          send.run(
            { chatId, message, modelChoice: newChatChoice ?? undefined },
            {
              onSuccess: () => {
                onSent();
                virtualizer.scrollToEnd();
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
        {chat?.parentId ? (
          <Link
            to="/"
            aria-label="Back to the chat"
            title="Back to the chat"
            className={buttonVariants({ variant: "ghost", size: "icon-sm" })}
          >
            <ChevronLeft aria-hidden />
          </Link>
        ) : null}
        <h1 className="m-0 truncate font-heading text-base font-medium">
          {chat?.parentId ? chat.title : "Chat"}
        </h1>
        {chat?.parentId ? (
          <span className="shrink-0 text-xs text-muted-foreground">Background task</span>
        ) : null}
      </PageBar>

      {/* The composer keeps its place in the tree, and with it the focus, when the first message is sent. */}
      <div className="relative min-h-0 flex-1">
        <div ref={parentRef} className="h-full overflow-y-auto">
          {chatId ? null : (
            <div className="flex h-full flex-col justify-end px-4 pb-6">
              <h2 className="m-0 text-center font-heading text-2xl font-medium">
                What can I do for you?
              </h2>
            </div>
          )}
          <div ref={contentRef} className={`mx-auto max-w-2xl px-4 py-6 ${chatId ? "" : "hidden"}`}>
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
                          approvals={approvals}
                          onTakeBack={takeBack.isPending ? null : handleTakeBack}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : null}
            <div className="flex w-full flex-col gap-4">
              {getRequestingTasks(tasks ?? []).map((task) => (
                <TaskRequests key={task.id} task={task} approvals={approvals} />
              ))}
            </div>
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
      {chatId ? null : <div className="flex-1" />}
    </div>
  );
}
