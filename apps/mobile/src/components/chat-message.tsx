import { useState } from "react";
import { Image, Pressable, Text, View } from "react-native";

import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { SetupHint } from "#/components/setup-hint.tsx";
import { chatImageSource } from "#/lib/api/chats.ts";
import { useConnection } from "#/lib/connection.ts";
import { useColors } from "#/lib/theme.ts";
import {
  type AssistantActivity,
  formatToolLabel,
  getAssistantActivity,
  TOOL_STATE_LABELS,
} from "#/lib/activity.ts";
import type { ChatMessage as Message, ChatPart } from "@clanki/contracts/chats/types";
import { AI_NOT_CONFIGURED } from "@clanki/contracts/errors";

/** What the user can fix in the settings of Clanki. */
const SETUP_ERRORS = new Set(["sign-in-required", "unavailable", AI_NOT_CONFIGURED]);

export function ChatMessage({ chatId, message }: { chatId: string; message: Message }) {
  const isUser = message.role === "user";
  const activity = getAssistantActivity(message);
  return (
    <View style={{ gap: 8, alignItems: isUser ? "flex-end" : "stretch" }}>
      {activity ? <Activity activity={activity} /> : null}
      {message.parts.map((part, index) => (
        // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
        <Part key={index} chatId={chatId} part={part} isUser={isUser} />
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

function Part({ chatId, part, isUser }: { chatId: string; part: ChatPart; isUser: boolean }) {
  const colors = useColors();
  if (part.type === "image") {
    return <Attachment chatId={chatId} imageId={part.id} />;
  }
  if (part.type === "tool-call" && part.state === "waiting") {
    return (
      <View
        style={{
          padding: 16,
          borderRadius: 14,
          borderCurve: "continuous",
          backgroundColor: colors.card,
        }}
      >
        <BodyText>
          Clanki asks for your approval: {formatToolLabel(part.name)}. Answer in Clanki on your
          computer.
        </BodyText>
      </View>
    );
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
  const session = useConnection();
  const [hasFailed, setHasFailed] = useState(false);
  if (hasFailed) {
    return <ErrorAlert title="Could not load the image" error="Open the chat again to retry." />;
  }
  return (
    <Image
      accessibilityLabel="Attachment"
      source={chatImageSource(session, chatId, imageId)}
      onError={() => setHasFailed(true)}
      resizeMode="contain"
      style={{ width: 220, height: 220, borderRadius: 20, backgroundColor: colors.card }}
    />
  );
}

/** What the assistant did or does besides writing. Opens to show all of it. */
function Activity({ activity: { label, thinking, toolCalls } }: { activity: AssistantActivity }) {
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
