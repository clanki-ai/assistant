import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { aiSettingsQuery } from "@clanki/client/data/ai-provider";
import { threadQuery } from "@clanki/client/data/chats";
import { errorReportsQuery } from "@clanki/client/data/error-reports";
import { useQuery } from "@clanki/client/react";
import { AskForErrorReports } from "#/components/chat/AskForErrorReports.tsx";
import { Chat } from "#/components/chat/Chat.tsx";
import { ConnectAi } from "#/components/chat/ConnectAi.tsx";
import { ErrorAlert } from "#/components/ErrorAlert.tsx";
import { Page } from "#/components/Page.tsx";

export const Route = createFileRoute("/_authenticated/")({ component: HomePage });

const CONNECTED_KEY = "ai-connected";

function HomePage() {
  const { data: thread, error } = useQuery(threadQuery());
  const { data: settings } = useQuery(aiSettingsQuery());
  const { data: reports, error: reportsError } = useQuery(errorReportsQuery());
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
  if (thread === null && !isConnected) {
    return <ConnectAi onEnd={() => setIsConnected(true)} />;
  }
  // Or the chat would show for a moment before the question.
  if (reports === undefined && reportsError === null) {
    return <Page>{null}</Page>;
  }
  return reports?.isOn === null && reports.dsn !== null ? (
    <AskForErrorReports />
  ) : (
    <Chat chatId={thread?.id} />
  );
}
