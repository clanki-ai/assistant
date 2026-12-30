import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator, View } from "react-native";

import { cancelScheduledTask, scheduledTasksQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { Page } from "#/components/page.tsx";
import { RemoveButton } from "#/components/remove-button.tsx";
import { InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { formatTimeAlone } from "@clanki/client/format-time";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export default function ScheduledTaskScreen() {
  const { taskId } = useLocalSearchParams<{ taskId: string }>();
  const router = useRouter();
  const { data: tasks, error } = useScreenQuery(scheduledTasksQuery());
  const cancel = useMutation(cancelScheduledTask);
  const task = tasks?.find(({ id }) => id === taskId);

  return (
    <Page>
      {!tasks && !error ? <ActivityIndicator accessibilityLabel="Loading the task" /> : null}
      <ErrorAlert title="Could not load the task" error={error} />
      <ErrorAlert title="Could not delete the task" error={cancel.error} />
      {task ? (
        <>
          <RemoveButton
            label="Delete this task"
            title={`Delete “${task.title}”?`}
            message="Clanki will not start it."
            action="Delete"
            isRemoving={cancel.isPending}
            onRemove={() => cancel.run(task.id, { onSuccess: () => router.back() })}
          />
          <Section title={task.title}>
            <RowGroup>
              <InfoRow title="Starts" value={formatTimeAlone(task.startsAt)} />
            </RowGroup>
          </Section>
          <Section title="What Clanki will do">
            <View style={{ paddingHorizontal: 16 }}>
              <Markdown text={task.brief} />
            </View>
          </Section>
        </>
      ) : null}
      {tasks && !task && !cancel.isPending ? (
        <BodyText>This task has started already, or was cancelled.</BodyText>
      ) : null}
    </Page>
  );
}
