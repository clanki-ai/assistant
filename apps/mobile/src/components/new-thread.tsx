import { useRouter } from "expo-router";
import { Alert } from "react-native";

import { startNewThread, threadQuery } from "@clanki/client/data/chats";
import { useMutation } from "@clanki/client/react";
import { ErrorAlert } from "#/components/error-alert.tsx";
import { ActionRow, RowGroup, Section } from "#/components/section.tsx";
import { useScreenQuery } from "#/lib/use-screen-query.ts";

export function NewThread() {
  const router = useRouter();
  const { data: thread } = useScreenQuery(threadQuery());
  const start = useMutation(startNewThread);

  const confirm = () =>
    Alert.alert(
      "Start a new thread?",
      "You cannot open this chat again, and its background tasks stop. Clanki keeps your notes, everything it made for you, and the tasks that start later.",
      [
        { text: "Cancel", style: "cancel" },
        {
          text: "Start a new thread",
          style: "destructive",
          onPress: () => start.run(undefined, { onSuccess: () => router.dismissTo("/") }),
        },
      ],
    );

  // There is nothing to end yet.
  if (thread === null) {
    return null;
  }
  return (
    <Section title="Start over">
      <RowGroup>
        <ActionRow
          title={start.isPending ? "Starting…" : "Start a new thread"}
          detail="For when the chat stops working, or to use another AI"
          isDisabled={start.isPending}
          onPress={confirm}
        />
      </RowGroup>
      <ErrorAlert title="Could not start a new thread" error={start.error} />
    </Section>
  );
}
