import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";

import { REPORT_LABELS } from "@clanki/client/tasks";
import type { TaskReport } from "@clanki/contracts/chats/tasks";
import { useColors } from "#/lib/theme.ts";

/** The report itself is the last answer of the task. */
export function TaskReportLine({ report: { taskId, title, status } }: { report: TaskReport }) {
  const router = useRouter();
  const colors = useColors();
  return (
    <Pressable
      accessibilityRole="link"
      hitSlop={12}
      onPress={() => router.push({ pathname: "/chats/[chatId]", params: { chatId: taskId } })}
    >
      <Text style={{ color: colors.mutedText, fontSize: 15, lineHeight: 21 }}>
        {REPORT_LABELS[status]}: <Text style={{ textDecorationLine: "underline" }}>{title}</Text>
      </Text>
    </Pressable>
  );
}
