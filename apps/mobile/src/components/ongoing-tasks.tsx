import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { useState } from "react";
import { Pressable, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import { chatTasksQuery } from "@clanki/client/data/chats";
import { getOngoingWork } from "@clanki/client/tasks";
import { ActivityDot } from "#/components/activity-dot.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { FoldArrow } from "#/components/fold-arrow.tsx";
import { fadeIn } from "#/lib/motion.ts";
import { ATTENTION, requestColors, useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

type OngoingTasksProps = {
  threadId: string;
  /** Goes to what a task asks, in the thread. */
  onShowRequests: () => void;
  /** Whether what the tasks ask is off the screen. */
  isAway: boolean;
  /** What stands out in the thread, of `findCurrentRequest`. */
  currentRequest: string | null;
};

export function OngoingTasks({
  threadId,
  onShowRequests,
  isAway,
  currentRequest,
}: OngoingTasksProps) {
  const router = useRouter();
  const colors = useColors();
  const [isOpen, setIsOpen] = useState(false);
  const { data: tasks, error } = useScreenQuery(chatTasksQuery(threadId));
  const work = tasks ? getOngoingWork(tasks) : null;
  // Not while the user sees the card itself, because only one thing stands out.
  const isCurrent =
    isAway &&
    work?.type === "needs-user" &&
    work.task.requests.some(({ id }) => id === currentRequest);
  const noticeColors = isCurrent ? requestColors : colors;
  const open = (chatId: string) => router.push({ pathname: "/chats/[chatId]", params: { chatId } });
  return (
    <>
      <ErrorAlert title="Could not load the background tasks" error={tasks ? null : error} />
      {work === null ? null : (
        <View
          // The chat goes on behind it.
          style={{
            alignSelf: work.type === "needs-user" ? "stretch" : "flex-start",
            maxWidth: "100%",
            paddingHorizontal: 14,
            borderRadius: 22,
            borderCurve: "continuous",
            borderWidth: 1,
            borderColor: isCurrent ? ATTENTION : colors.border,
            backgroundColor: isCurrent ? ATTENTION : colors.background,
          }}
        >
          {work.type === "needs-user" ? (
            <Pressable
              accessibilityRole="button"
              onPress={onShowRequests}
              style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 12 }}
            >
              <Text numberOfLines={2} style={{ flex: 1, color: noticeColors.text, fontSize: 15 }}>
                <Text style={{ fontWeight: "600" }}>{work.task.title}</Text> needs you
              </Text>
              <Text style={{ color: noticeColors.link, fontSize: 15, fontWeight: "600" }}>
                Show
              </Text>
            </Pressable>
          ) : null}
          {work.type === "one" ? (
            <Line text={`Working on: ${work.task.title}`} onPress={() => open(work.task.id)} />
          ) : null}
          {work.type === "several" ? (
            <>
              <Line
                text={`Working on ${work.tasks.length} things`}
                isExpanded={isOpen}
                onPress={() => setIsOpen(!isOpen)}
              />
              {isOpen ? (
                <Animated.View entering={fadeIn(150)}>
                  {work.tasks.map(({ id, title }) => (
                    <Pressable
                      key={id}
                      accessibilityRole="button"
                      onPress={() => open(id)}
                      style={{ minHeight: 44, justifyContent: "center", paddingLeft: 16 }}
                    >
                      <Text numberOfLines={1} style={{ color: colors.text, fontSize: 15 }}>
                        {title}
                      </Text>
                    </Pressable>
                  ))}
                </Animated.View>
              ) : null}
            </>
          ) : null}
        </View>
      )}
    </>
  );
}

type LineProps = {
  text: string;
  /** Of a line that opens the list below it, and not another screen. */
  isExpanded?: boolean;
  onPress: () => void;
};

function Line({ text, isExpanded, onPress }: LineProps) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={isExpanded === undefined ? undefined : { expanded: isExpanded }}
      onPress={onPress}
      style={{ minHeight: 44, flexDirection: "row", alignItems: "center", gap: 8 }}
    >
      <ActivityDot />
      <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.mutedText, fontSize: 15 }}>
        {text}
      </Text>
      {isExpanded === undefined ? (
        <SymbolView name="chevron.right" size={11} weight="semibold" tintColor={colors.mutedText} />
      ) : (
        <FoldArrow isOpen={isExpanded} />
      )}
    </Pressable>
  );
}
