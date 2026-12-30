import { type ComponentRef, type ReactElement, type Ref, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";

import type { Approvals } from "@clanki/client/approvals";
import { chatImageQuery, isRequest, needsAiSettings } from "@clanki/client/data/chats";
import { getMessageItems, type MessageItem } from "@clanki/client/message-items";
import { useSteadyText } from "@clanki/client/steady-text";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import { ActivityDot } from "#/components/activity-dot.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { describeAnswerError } from "@clanki/client/limits";
import { formatTime } from "@clanki/client/format-time";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { QuestionCard } from "#/components/question-card.tsx";
import { ServerOfferCard } from "#/components/server-offer-card.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { TaskReportLine } from "#/components/task-report-line.tsx";
import { Fold } from "#/components/fold.tsx";
import { ToolApprovalCard } from "#/components/tool-approval-card.tsx";
import { useConnection } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { Chat, ChatMessage as Message } from "@clanki/contracts/chats/types";

type ChatMessageProps = {
  chat: Chat;
  message: Message;
  /** When it was sent, unless that is clear from the messages before it. */
  heading: string | null;
  isLatest: boolean;
  approvals: Approvals;
  /** Around the first card that waits for the user. */
  requestRef: Ref<ComponentRef<typeof View>>;
  /** Null while it takes one back. */
  onTakeBack: ((message: Message) => void) | null;
};

const isRequestItem = (item: MessageItem) =>
  (item.type === "approval" && isRequest(item.call)) ||
  (item.type === "question" && isRequest(item.part));

export function ChatMessage({
  chat,
  message,
  heading,
  isLatest,
  approvals,
  requestRef,
  onTakeBack,
}: ChatMessageProps) {
  const colors = useColors();
  const items = getMessageItems(chat, message, isLatest);
  const firstRequest = items.find(({ item }) => isRequestItem(item));
  return (
    <View style={{ gap: 10, alignItems: message.role === "user" ? "flex-end" : "stretch" }}>
      {heading === null ? null : (
        <Text
          accessibilityRole="header"
          style={{
            alignSelf: "center",
            paddingVertical: 6,
            color: colors.mutedText,
            fontSize: 13,
          }}
        >
          {heading}
        </Text>
      )}
      {items.map(({ key, item }) => {
        const drawn = (
          <MessageItemView
            key={key}
            item={item}
            chatId={chat.id}
            approvals={approvals}
            onTakeBack={onTakeBack && (() => onTakeBack(message))}
          />
        );
        return key === firstRequest?.key ? (
          <View key="request" ref={requestRef}>
            {drawn}
          </View>
        ) : (
          drawn
        );
      })}
    </View>
  );
}

const BUBBLE_PADDING = 16;
const BUBBLE = {
  maxWidth: "88%",
  paddingVertical: 10,
  paddingHorizontal: BUBBLE_PADDING,
  borderRadius: 20,
  borderCurve: "continuous",
} as const;
/** In line with the text of an answer. */
const NOTE = { paddingHorizontal: BUBBLE_PADDING };

type MessageItemViewProps = {
  item: MessageItem;
  chatId: string;
  approvals: Approvals;
  onTakeBack: (() => void) | null;
};

function MessageItemView({
  item,
  chatId,
  approvals,
  onTakeBack,
}: MessageItemViewProps): ReactElement {
  const colors = useColors();
  switch (item.type) {
    case "user-text":
      return (
        <View
          style={{
            ...BUBBLE,
            backgroundColor: colors.primary,
            opacity: item.isWaiting ? 0.6 : 1,
          }}
        >
          <Markdown text={item.text} color={colors.primaryText} />
        </View>
      );
    case "answer":
      return (
        <View style={{ ...BUBBLE, alignSelf: "flex-start", backgroundColor: colors.card }}>
          <Markdown text={item.text} />
        </View>
      );
    case "brief":
      return (
        <>
          <BodyText isMuted>Written by Clanki</BodyText>
          <Markdown text={item.text} />
        </>
      );
    case "image":
      return <Attachment chatId={chatId} imageId={item.imageId} />;
    case "question":
      return <QuestionCard chatId={chatId} part={item.part} />;
    case "approval":
      return <ToolApprovalCard chatId={chatId} call={item.call} approvals={approvals} />;
    case "server-offer":
      return (
        <ServerOfferCard
          chatId={chatId}
          offered={item.offered}
          isLatest={item.isLatest}
          isAnswering={item.isAnswering}
        />
      );
    case "report":
      return (
        <View style={NOTE}>
          <TaskReportLine report={item.report} />
        </View>
      );
    case "switch":
      return <SwitchLine to={item.to} />;
    case "current-step":
      return <CurrentStep step={item.step} />;
    case "steps-taken":
      return <StepsTaken steps={item.steps} />;
    case "waiting":
      return (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <BodyText isMuted>Waiting</BodyText>
          <Pressable
            accessibilityRole="button"
            disabled={onTakeBack === null}
            hitSlop={12}
            onPress={() => onTakeBack?.()}
          >
            <Text style={{ color: colors.link, fontSize: 17 }}>Take back</Text>
          </Pressable>
        </View>
      );
    case "stopped":
      return (
        <View style={NOTE}>
          <BodyText isMuted>{item.text}</BodyText>
        </View>
      );
    case "failed":
      return (
        <ErrorAlert
          title="Could not finish the answer"
          error={describeAnswerError(item.error, formatTime)}
          action={needsAiSettings(item.error) ? <SetupHint /> : null}
        />
      );
  }
}

function SwitchLine({ to }: { to: string }) {
  const colors = useColors();
  const line = { flex: 1, height: 1, backgroundColor: colors.border };
  return (
    <View style={{ alignSelf: "stretch", flexDirection: "row", alignItems: "center", gap: 12 }}>
      <View style={line} />
      <Text style={{ color: colors.mutedText, fontSize: 13 }}>Switched to {to}</Text>
      <View style={line} />
    </View>
  );
}

function Attachment({ chatId, imageId }: { chatId: string; imageId: string }) {
  const colors = useColors();
  const connection = useConnection();
  const isDirect = connection.type === "token";
  const { data, error } = useScreenQuery(isDirect ? null : chatImageQuery(chatId, imageId));
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed || (!data && error)) {
    return (
      <ErrorAlert
        title="Could not load the image"
        error={hasFailed ? "Open the chat again to retry." : error}
      />
    );
  }
  // The phone loads it faster by itself, but cannot do that through the relay.
  const source = isDirect
    ? {
        uri: `${connection.origin}${buildPath(chatImageApi.path, { chatId, imageId })}`,
        headers: { authorization: `Bearer ${connection.token}` },
      }
    : { uri: data };
  const style = { width: 220, height: 220, borderRadius: 20, backgroundColor: colors.card };
  // An image without an address reports an error.
  if (!source.uri) {
    return <View style={style} />;
  }
  return (
    <Image
      accessibilityLabel="Attachment"
      source={source}
      onError={() => setHasFailed(true)}
      resizeMode="contain"
      style={style}
    />
  );
}

function CurrentStep({ step }: { step: string }) {
  const colors = useColors();
  return (
    <View style={{ ...NOTE, flexDirection: "row", alignItems: "center", gap: 8 }}>
      <ActivityDot />
      <Text
        numberOfLines={1}
        accessibilityLiveRegion="polite"
        style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15, lineHeight: 21 }}
      >
        {useSteadyText(step)}
      </Text>
    </View>
  );
}

function StepsTaken({ steps }: Pick<Extract<MessageItem, { type: "steps-taken" }>, "steps">) {
  const colors = useColors();
  return (
    <View style={{ ...NOTE, gap: 6 }}>
      <Fold title="What I did">
        {steps.map(({ id, label }) => (
          <Text key={id} style={{ color: colors.mutedText, fontSize: 15, lineHeight: 21 }}>
            • {label}
          </Text>
        ))}
      </Fold>
    </View>
  );
}
