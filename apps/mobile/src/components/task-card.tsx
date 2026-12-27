import { useRouter } from "expo-router";
import { SymbolView } from "expo-symbols";
import { Pressable, ScrollView, Text, View } from "react-native";

import { chatTasksQuery } from "@clanki/client/data/chats";
import { isAtWork, TASK_STATE_LABELS } from "@clanki/client/tasks";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { useColors } from "#/lib/theme.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

function useOpenTask() {
  const router = useRouter();
  return (chatId: string) => router.push({ pathname: "/chats/[chatId]", params: { chatId } });
}

type TaskCardProps = { chatId: string; callId: string; title: string };

export function TaskCard({ chatId, callId, title }: TaskCardProps) {
  const colors = useColors();
  const open = useOpenTask();
  const { data: tasks, error } = useScreenQuery(chatTasksQuery(chatId));
  const task = tasks?.find((candidate) => candidate.callId === callId);
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Background task: ${title}`}
        accessibilityValue={{ text: task ? TASK_STATE_LABELS[task.state] : "" }}
        disabled={!task}
        onPress={() => task && open(task.id)}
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
          <Text style={{ color: colors.mutedText, fontSize: 14 }}>Background task</Text>
          <Text style={{ color: colors.text, fontSize: 16, lineHeight: 22, fontWeight: "600" }}>
            {title}
          </Text>
        </View>
        {task ? (
          <>
            <Text
              style={{
                color:
                  task.state === "failed"
                    ? colors.error
                    : task.state === "waiting"
                      ? colors.link
                      : colors.mutedText,
                fontSize: 15,
              }}
            >
              {TASK_STATE_LABELS[task.state]}
            </Text>
            <SymbolView
              name="chevron.right"
              size={13}
              weight="semibold"
              tintColor={colors.mutedText}
            />
          </>
        ) : null}
      </Pressable>
      <ErrorAlert title="Could not load the state of this task" error={error} />
    </>
  );
}

/** One line, because it lies on top of the chat. */
export function TasksAtWork({ threadId }: { threadId: string }) {
  const colors = useColors();
  const open = useOpenTask();
  const { data: tasks, error } = useScreenQuery(chatTasksQuery(threadId));
  if (!tasks) {
    return <ErrorAlert title="Could not load the background tasks" error={error} />;
  }
  const atWork = tasks.filter((task) => isAtWork(task));
  if (atWork.length === 0) {
    return null;
  }
  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      contentContainerStyle={{ gap: 8 }}
    >
      {atWork.map(({ id, title, state }) => (
        <Pressable
          key={id}
          accessibilityRole="button"
          accessibilityLabel={`Background task: ${title}`}
          accessibilityValue={{ text: TASK_STATE_LABELS[state] }}
          onPress={() => open(id)}
          style={({ pressed }) => ({
            minHeight: 44,
            maxWidth: 260,
            flexDirection: "row",
            alignItems: "center",
            gap: 8,
            paddingHorizontal: 14,
            borderRadius: 22,
            borderWidth: 1,
            borderColor: state === "waiting" ? colors.primary : colors.border,
            backgroundColor: colors.background,
            opacity: pressed ? 0.7 : 1,
          })}
        >
          <Text numberOfLines={1} style={{ flexShrink: 1, color: colors.text, fontSize: 15 }}>
            {title}
          </Text>
          <Text style={{ color: colors.mutedText, fontSize: 15 }}>{TASK_STATE_LABELS[state]}</Text>
        </Pressable>
      ))}
    </ScrollView>
  );
}
