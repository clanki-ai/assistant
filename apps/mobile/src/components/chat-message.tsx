import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";

import { type Approvals, isApprovalVisible } from "@clanki/client/approvals";
import {
  type AssistantActivity,
  chatImageQuery,
  formatToolLabel,
  getAssistantActivity,
  SETUP_ERRORS,
  TOOL_STATE_LABELS,
} from "@clanki/client/data/chats";
import { getOfferedServer } from "@clanki/client/server-offer";
import { getStartedTask, REPORT_LABELS } from "@clanki/client/tasks";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import { BodyText } from "#/components/body-text.tsx";
import { describeAnswerError } from "@clanki/client/limits";
import { formatTime } from "#/lib/format-time.ts";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { QuestionCard } from "#/components/question-card.tsx";
import { ServerOfferCard } from "#/components/server-offer-card.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { TaskCard } from "#/components/task-card.tsx";
import { Fold } from "#/components/fold.tsx";
import { ToolApprovalCard } from "#/components/tool-approval-card.tsx";
import { useConnection } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";
import type { ChatMessage as Message, ChatPart } from "@clanki/contracts/chats/types";

type ChatMessageProps = {
  chatId: string;
  message: Message;
  isLatest: boolean;
  approvals: Approvals;
  /** Null while it takes one back. */
  onTakeBack: ((message: Message) => void) | null;
};

export function ChatMessage({
  chatId,
  message,
  isLatest,
  approvals,
  onTakeBack,
}: ChatMessageProps) {
  const colors = useColors();
  const isUser = message.role === "user";
  const activity = getAssistantActivity(message);
  const hasActivity =
    activity !== null &&
    (activity.thinking !== "" ||
      activity.toolCalls.length > 0 ||
      message.parts.at(-1)?.type !== "text");
  return (
    <View style={{ gap: 10, alignItems: isUser ? "flex-end" : "stretch" }}>
      {hasActivity ? <Activity label={getLabel(message, activity)} activity={activity} /> : null}
      {message.parts.map((part, index) => (
        <Part
          // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
          key={index}
          chatId={chatId}
          part={part}
          role={message.role}
          isWaiting={message.status === "waiting"}
          isLatest={isLatest && message.status !== "running"}
          approvals={approvals}
        />
      ))}
      {isUser && message.status === "waiting" ? (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
          <BodyText isMuted>Waiting</BodyText>
          <Pressable
            accessibilityRole="button"
            disabled={onTakeBack === null}
            hitSlop={12}
            onPress={() => onTakeBack?.(message)}
          >
            <Text style={{ color: colors.link, fontSize: 17 }}>Take back</Text>
          </Pressable>
        </View>
      ) : null}
      {message.status === "stopped" ? <BodyText isMuted>This answer was stopped.</BodyText> : null}
      <ErrorAlert
        title="Could not finish the answer"
        error={message.error && describeAnswerError(message.error, formatTime)}
        action={message.error && SETUP_ERRORS.has(message.error.code) ? <SetupHint /> : null}
      />
    </View>
  );
}

function getLabel({ parts }: Message, { isRunning, toolCalls }: AssistantActivity): string {
  if (toolCalls.some(({ state }) => state === "waiting")) {
    return "Waiting for your approval";
  }
  return isRunning && parts.at(-1)?.type !== "text" ? "Thinking…" : "Thinking";
}

type PartProps = {
  chatId: string;
  part: ChatPart;
  role: Message["role"];
  isWaiting: boolean;
  isLatest: boolean;
  approvals: Approvals;
};

function Part({ chatId, part, role, isWaiting, isLatest, approvals }: PartProps) {
  const colors = useColors();
  if (part.type === "image") {
    return <Attachment chatId={chatId} imageId={part.id} />;
  }
  if (part.type === "question") {
    return <QuestionCard chatId={chatId} part={part} />;
  }
  if (part.type === "tool-call" && isApprovalVisible(part)) {
    return <ToolApprovalCard call={part} approvals={approvals} />;
  }
  const started = getStartedTask(part);
  if (part.type === "tool-call" && started !== null) {
    return <TaskCard chatId={chatId} callId={part.id} started={started} />;
  }
  const offered = getOfferedServer(part);
  if (offered !== null) {
    return <ServerOfferCard chatId={chatId} offered={offered} isLatest={isLatest} />;
  }
  if (part.type === "report") {
    const { title, status, error, text } = part;
    return (
      <Fold title={`${REPORT_LABELS[status]}: ${title}`}>
        {error === null ? null : <BodyText isMuted>{error}</BodyText>}
        <Markdown text={text} />
      </Fold>
    );
  }
  if (part.type === "switch") {
    return <SwitchLine to={part.to} />;
  }
  if (part.type !== "text" || part.text.trim() === "") {
    return null;
  }
  if (role === "clanki") {
    return (
      <>
        <BodyText isMuted>Written by Clanki</BodyText>
        <Markdown text={part.text} />
      </>
    );
  }
  return role === "user" ? (
    <View
      style={{
        maxWidth: "88%",
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 20,
        borderCurve: "continuous",
        backgroundColor: colors.primary,
        opacity: isWaiting ? 0.6 : 1,
      }}
    >
      <Markdown text={part.text} color={colors.primaryText} />
    </View>
  ) : (
    <Markdown text={part.text} />
  );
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

function Activity({
  label,
  activity: { thinking, toolCalls },
}: {
  label: string;
  activity: AssistantActivity;
}) {
  const colors = useColors();
  const style = { color: colors.mutedText, fontSize: 15, lineHeight: 21 };
  return (
    <View style={{ gap: 6 }}>
      <Fold title={label}>
        {thinking ? (
          <Text selectable style={style}>
            {thinking}
          </Text>
        ) : null}
        {toolCalls.map((call) => (
          <Text key={call.id} style={style}>
            • {[formatToolLabel(call), TOOL_STATE_LABELS[call.state]].filter(Boolean).join(" · ")}
          </Text>
        ))}
      </Fold>
    </View>
  );
}
