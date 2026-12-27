import { createFileRoute } from "@tanstack/react-router";

import { threadQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { Chat } from "#/components/chat/Chat.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";

export const Route = createFileRoute("/_authenticated/")({ component: HomePage });

function HomePage() {
  const { data: thread, error } = useQuery(threadQuery());
  if (thread === undefined) {
    return (
      <Page>
        <ErrorAlert title="Could not load the chat" error={error} />
      </Page>
    );
  }
  return <Chat chatId={thread?.id} />;
}
