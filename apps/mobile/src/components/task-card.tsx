import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";

import { chatTasksQuery, scheduledTasksQuery } from "@clanki/client/data/chats";
import { formatStart, isAtWork, TASK_STATE_LABELS } from "@clanki/client/tasks";
import type { StartTaskInput } from "@clanki/contracts/chats/tasks";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

function useOpenTask() {
  const router = useRouter();
  return (chatId: string) => router.push({ pathname: "/chats/[chatId]", params: { chatId } });
}

function useOpenScheduledTask() {
  const router = useRouter();
  return (taskId: string) =>
    router.push({ pathname: "/scheduled-tasks/[taskId]", params: { taskId } });
}

type TaskCardProps = { chatId: string; callId: string; started: StartTaskInput };

export function TaskCard({ chatId, callId, started: { title, startAt } }: TaskCardProps) {
  const colors = useColors();
  const open = useOpenTask();
  const openScheduled = useOpenScheduledTask();
  const { data: tasks, error } = useScreenQuery(chatTasksQuery(chatId));
  const task = tasks?.find((candidate) => candidate.callId === callId);
  const later = useScreenQuery(startAt ? scheduledTasksQuery() : null);
  const scheduled = later.data?.find((candidate) => candidate.callId === callId);
  const isCancelled = tasks !== undefined && !task && later.data !== undefined && !scheduled;
  const state = task ? TASK_STATE_LABELS[task.state] : isCancelled ? "Cancelled" : "";
  const label = scheduled ? `Starts ${formatStart(scheduled)}` : "Background task";
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Background task: ${title}`}
        accessibilityValue={{ text: scheduled ? label : state }}
        disabled={!task && !scheduled}
        onPress={() => {
          if (task) {
            open(task.id);
          } else if (scheduled) {
            openScheduled(scheduled.id);
          }
        }}
        style={({ pressed }) => ({
          flexDirection: "row",
          alignItems: "center",
          gap: 12,
          padding: 14,
          borderRadius: 14,
          borderCurve: "continuous",
          borderWidth: 1,
          borderColor: colors.border,
          backgroundColor: pressed ? colors.card : colors.background,
        })}
      >
        <View style={{ flex: 1, gap: 2 }}>
          <Text style={{ color: colors.mutedText, fontSize: 14 }}>{label}</Text>
          <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}>
            {title}
          </Text>
        </View>
        <Text
          style={{
            color:
              task?.state === "failed"
                ? colors.error
                : task?.state === "waiting"
                  ? colors.link
                  : colors.mutedText,
            fontSize: 15,
          }}
        >
          {state}
        </Text>
        {task || scheduled ? (
          <SymbolView
            name="chevron.right"
            size={13}
            weight="semibold"
            tintColor={colors.mutedText}
          />
        ) : null}
      </Pressable>
      <ErrorAlert title="Could not load the state of this task" error={error ?? later.error} />
    </>
  );
}

/** One line, because it lies on top of the chat. Without a thread, some can still start later. */
export function TaskStrip({ threadId }: { threadId: string | null }) {
  const open = useOpenTask();
  const openScheduled = useOpenScheduledTask();
  const { data: tasks, error } = useScreenQuery(
    threadId === null ? null : chatTasksQuery(threadId),
  );
  const later = useScreenQuery(scheduledTasksQuery());
  const atWork = tasks?.filter((task) => isAtWork(task));
  return (
    <>
      <ErrorAlert
        title="Could not load the background tasks"
        error={(tasks ? null : error) ?? (later.data ? null : later.error)}
      />
      {(atWork?.length ?? 0) + (later.data?.length ?? 0) > 0 ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={{ gap: 8 }}
        >
          {atWork?.map(({ id, title, state }) => (
            <TaskChip
              key={id}
              title={title}
              state={TASK_STATE_LABELS[state]}
              needsUser={state === "waiting"}
              onPress={() => open(id)}
            />
          ))}
          {later.data?.map((task) => (
            <TaskChip
              key={task.id}
              title={task.title}
              state={formatStart(task)}
              onPress={() => openScheduled(task.id)}
            />
          ))}
        </ScrollView>
      ) : null}
    </>
  );
}

function TaskChip({
  title,
  state,
  needsUser = false,
  onPress,
}: {
  title: string;
  state: string;
  needsUser?: boolean;
  onPress: () => void;
}) {
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`Background task: ${title}`}
      accessibilityValue={{ text: state }}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        maxWidth: 300,
        flexDirection: "row",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 14,
        borderRadius: 22,
        borderWidth: 1,
        borderColor: needsUser ? colors.primary : colors.border,
        backgroundColor: colors.background,
        opacity: pressed ? 0.7 : 1,
      })}
    >
      <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}>
        {title}
      </Text>
      <Text style={{ color: colors.mutedText, fontSize: 15 }}>{state}</Text>
    </Pressable>
  );
}
