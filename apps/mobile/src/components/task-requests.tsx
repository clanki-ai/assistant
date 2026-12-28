import { Text, View } from "react-native";

import type { Approvals } from "@clanki/client/approvals";
import type { Task } from "@clanki/contracts/chats/tasks";
import { QuestionCard } from "#/components/question-card.tsx";
import { ToolApprovalCard } from "#/components/tool-approval-card.tsx";
import { useColors } from "#/lib/theme.ts";

/** What a background task asks. The user answers here, and never has to open the task. */
export function TaskRequests({
  task: { id, title, requests },
  approvals,
}: {
  task: Task;
  approvals: Approvals;
}) {
  const colors = useColors();
  return (
    <View style={{ gap: 8 }}>
      <Text style={{ color: colors.mutedText, fontSize: 14 }}>Background task: {title}</Text>
      {requests.map((request) =>
        request.type === "question" ? (
          <QuestionCard key={request.id} chatId={id} part={request} hidesKeyboard={false} />
        ) : (
          <ToolApprovalCard
            key={request.id}
            chatId={id}
            call={request}
            approvals={approvals}
            hidesKeyboard={false}
          />
        ),
      )}
    </View>
  );
}
