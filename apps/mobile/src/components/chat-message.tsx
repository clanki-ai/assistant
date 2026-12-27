import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";

import {
  type AssistantActivity,
  formatToolLabel,
  getAssistantActivity,
  SETUP_ERRORS,
  TOOL_STATE_LABELS,
} from "@clanki/client/data/chats";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { ToolApprovalCard } from "#/components/tool-approval-card.tsx";
import { useConnection } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import type { Approvals } from "#/lib/use-approvals.ts";
import type { ChatMessage as Message, ChatPart } from "@clanki/contracts/chats/types";

type ChatMessageProps = { chatId: string; message: Message; approvals: Approvals };

export function ChatMessage({ chatId, message, approvals }: ChatMessageProps) {
  const isUser = message.role === "user";
  const activity = getAssistantActivity(message);
  const hasActivity =
    activity !== null &&
    (activity.thinking !== "" ||
      activity.toolCalls.length > 0 ||
      message.parts.at(-1)?.type !== "text");
  return (
    <View style={{ gap: 8, alignItems: isUser ? "flex-end" : "stretch" }}>
      {hasActivity ? <Activity label={getLabel(message, activity)} activity={activity} /> : null}
      {message.parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
        <Part key={index} chatId={chatId} part={part} isUser={isUser} approvals={approvals} />
      ))}
      {message.status === "stopped" ? <BodyText isMuted>You stopped this answer.</BodyText> : null}
      <ErrorAlert
        title="Could not finish the answer"
        error={message.error?.message}
        action={message.error && SETUP_ERRORS.has(message.error.code) ? <SetupHint /> : null}
      />
    </View>
  );
}

function getLabel({ parts }: Message, { isRunning, toolCalls }: AssistantActivity): string {
  if (toolCalls.some(({ state }) => state === "waiting")) {
    return "Waiting for your approval";
  }
  // The answer itself shows that the assistant is writing.
  return isRunning && parts.at(-1)?.type !== "text" ? "Thinking…" : "Reasoning";
}

type PartProps = { chatId: string; part: ChatPart; isUser: boolean; approvals: Approvals };

function Part({ chatId, part, isUser, approvals }: PartProps) {
  const colors = useColors();
  if (part.type === "image") {
    return <Attachment chatId={chatId} imageId={part.id} />;
  }
  if (part.type === "tool-call" && part.state === "waiting") {
    return <ToolApprovalCard call={part} approvals={approvals} />;
  }
  if (part.type !== "text" || part.text.trim() === "") {
    return null;
  }
  return isUser ? (
    <View
      style={{
        maxWidth: "88%",
        paddingVertical: 10,
        paddingHorizontal: 16,
        borderRadius: 20,
        borderCurve: "continuous",
        backgroundColor: colors.primary,
      }}
    >
      <Markdown text={part.text} color={colors.primaryText} />
    </View>
  ) : (
    <Markdown text={part.text} />
  );
}

function Attachment({ chatId, imageId }: { chatId: string; imageId: string }) {
  const colors = useColors();
  const { origin, token } = useConnection();
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) {
    return <ErrorAlert title="Could not load the image" error="Open the chat again to retry." />;
  }
  return (
    <Image
      accessibilityLabel="Attachment"
      source={{
        uri: `${origin}${buildPath(chatImageApi.path, { chatId, imageId })}`,
        headers: { authorization: `Bearer ${token}` },
      }}
      onError={() => setHasFailed(true)}
      resizeMode="contain"
      style={{ width: 220, height: 220, borderRadius: 20, backgroundColor: colors.card }}
    />
  );
}

/** What the assistant did or does besides writing. Opens to show all of it. */
function Activity({
  label,
  activity: { thinking, toolCalls },
}: {
  label: string;
  activity: AssistantActivity;
}) {
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  const style = { color: colors.mutedText, fontSize: 15, lineHeight: 21 };
  return (
    <View style={{ gap: 6 }}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded: isOpen }}
        hitSlop={12}
        onPress={() => setIsOpen(!isOpen)}
      >
        <Text style={style}>
          {label} {isOpen ? "▾" : "▸"}
        </Text>
      </Pressable>
      {isOpen && thinking ? (
        <Text selectable style={style}>
          {thinking}
        </Text>
      ) : null}
      {isOpen
        ? toolCalls.map(({ id, name, state }) => (
            <Text key={id} style={style}>
              • {[formatToolLabel(name), TOOL_STATE_LABELS[state]].filter(Boolean).join(" · ")}
            </Text>
          ))
        : null}
    </View>
  );
}
