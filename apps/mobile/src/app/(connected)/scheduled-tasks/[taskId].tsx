import { useLocalSearchParams, useRouter } from "expo-router";
import { ActivityIndicator } from "react-native";

import { cancelScheduledTask, scheduledTasksQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { BodyText } from "#/components/body-text.tsx";
import { Button } from "#/components/button.tsx";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { Markdown } from "#/components/markdown.tsx";
import { Page } from "#/components/page.tsx";
import { InfoRow, RowGroup, Section } from "#/components/section.tsx";
import { formatTime } from "#/lib/format-time.ts";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

/** What a task will do that starts later. */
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
      {task ? (
        <>
          <RowGroup>
            <InfoRow title={task.title} detail={`Starts ${formatTime(task.startsAt)}`} />
          </RowGroup>
          <Section title="What Clanki will do">
            <Markdown text={task.brief} />
          </Section>
          <Button
            label="Cancel task"
            isDisabled={cancel.isPending}
            onPress={() => cancel.run(task.id, { onSuccess: () => router.back() })}
          />
        </>
      ) : null}
      {tasks && !task && !cancel.isPending ? (
        <BodyText>This task has started already, or was cancelled.</BodyText>
      ) : null}
      <ErrorAlert title="Could not cancel the task" error={cancel.error} />
    </Page>
  );
}
