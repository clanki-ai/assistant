import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { aiSettingsQuery } from "@clanki/client/data/ai-provider";
import { threadQuery } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { Chat } from "#/components/chat/Chat.tsx";
import { ConnectAi } from "#/components/chat/ConnectAi.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";

export const Route = createFileRoute("/_authenticated/")({ component: HomePage });

const CONNECTED_KEY = "ai-connected";

function HomePage() {
  const { data: thread, error } = useQuery(threadQuery());
  const { data: settings } = useQuery(aiSettingsQuery());
  /** Whether an AI has answered. Stays false while the user connects one, until they go to the chat. */
  const [isConnected, setIsConnected] = useState(
    () => window.localStorage.getItem(CONNECTED_KEY) !== null,
  );
  if (thread && !isConnected) {
    setIsConnected(true);
  } else if (thread === null && isConnected && settings?.chat === null) {
    // The user signed out of the last one.
    setIsConnected(false);
  }

  // oxlint-disable-next-line clanki/no-unreasoned-state-sync -- for the next visit
  useEffect(() => {
    if (isConnected) {
      window.localStorage.setItem(CONNECTED_KEY, "true");
    }
  }, [isConnected]);

  if (thread === undefined) {
    return (
      <Page>
        <ErrorAlert title="Could not load the chat" error={error} />
      </Page>
    );
  }
  return thread === null && !isConnected ? (
    <ConnectAi onEnd={() => setIsConnected(true)} />
  ) : (
    <Chat chatId={thread?.id} />
  );
}
