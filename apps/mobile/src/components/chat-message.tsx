import { type ComponentRef, type Ref, useState } from "react";
import { Image, Pressable, Text, View } from "react-native";

import { type Approvals, isApprovalVisible } from "@clanki/client/approvals";
import {
  chatImageQuery,
  getCurrentStep,
  getStepsTaken,
  isRequest,
  SETUP_ERRORS,
} from "@clanki/client/data/chats";
import { getOfferedServer } from "@clanki/client/server-offer";
import { useSteadyText } from "@clanki/client/steady-text";
import { buildPath } from "@clanki/contracts/api/contract";
import { chatImageApi } from "@clanki/contracts/api/endpoints";
import { ActivityDot } from "#/components/activity-dot.tsx";
import { BodyText } from "#/components/body-text.tsx";
import { describeAnswerError } from "@clanki/client/limits";
import { formatTime } from "#/lib/format-time.ts";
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
import type { ChatMessage as Message, ChatPart } from "@clanki/contracts/chats/types";

type ChatMessageProps = {
  chatId: string;
  isTask: boolean;
  message: Message;
  isLatest: boolean;
  approvals: Approvals;
  /** Around the first card that waits for the user. */
  requestRef: Ref<ComponentRef<typeof View>>;
  /** Null while it takes one back. */
  onTakeBack: ((message: Message) => void) | null;
};

export function ChatMessage({
  chatId,
  isTask,
  message,
  isLatest,
  approvals,
  requestRef,
  onTakeBack,
}: ChatMessageProps) {
  const colors = useColors();
  const isUser = message.role === "user";
  const step = getCurrentStep(message);
  // The thread shows what a task asks.
  const parts = message.parts.filter((part) => !isTask || !isRequest(part));
  const firstRequest = parts.findIndex((part) => isRequest(part));
  return (
    <View style={{ gap: 10, alignItems: isUser ? "flex-end" : "stretch" }}>
      {parts.map((part, index) => {
        const drawn = (
          <Part
            // oxlint-disable-next-line react/no-array-index-key -- parts have no ID, and are only added at the end
            key={index}
            chatId={chatId}
            part={part}
            role={message.role}
            isWaiting={message.status === "waiting"}
            isLatest={isLatest}
            isAnswering={message.status === "running"}
            approvals={approvals}
          />
        );
        return index === firstRequest ? (
          <View key="request" ref={requestRef}>
            {drawn}
          </View>
        ) : (
          drawn
        );
      })}
      {step === null ? null : <CurrentStep step={step} />}
      <StepsTaken message={message} />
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

type PartProps = {
  chatId: string;
  part: ChatPart;
  role: Message["role"];
  isWaiting: boolean;
  isLatest: boolean;
  isAnswering: boolean;
  approvals: Approvals;
};

function Part({ chatId, part, role, isWaiting, isLatest, isAnswering, approvals }: PartProps) {
  const colors = useColors();
  if (part.type === "image") {
    return <Attachment chatId={chatId} imageId={part.id} />;
  }
  if (part.type === "question") {
    return <QuestionCard chatId={chatId} part={part} />;
  }
  if (part.type === "tool-call" && isApprovalVisible(part)) {
    return <ToolApprovalCard chatId={chatId} call={part} approvals={approvals} />;
  }
  const offered = getOfferedServer(part);
  if (offered !== null) {
    return (
      <ServerOfferCard
        chatId={chatId}
        offered={offered}
        isLatest={isLatest}
        isAnswering={isAnswering}
      />
    );
  }
  if (part.type === "report") {
    return <TaskReportLine report={part} />;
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

function CurrentStep({ step }: { step: string }) {
  const colors = useColors();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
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

function StepsTaken({ message }: { message: Message }) {
  const colors = useColors();
  const steps = getStepsTaken(message);
  return steps.length === 0 ? null : (
    <View style={{ gap: 6 }}>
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
