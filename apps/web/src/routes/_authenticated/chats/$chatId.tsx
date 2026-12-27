import { createFileRoute, Navigate } from "@tanstack/react-router";

import { chatQuery, isChatGone } from "@clanki/client/data/chats";
import { useQuery } from "@clanki/client/react";
import { Chat } from "#/components/chat/Chat.tsx";

export const Route = createFileRoute("/_authenticated/chats/$chatId")({ component: TaskPage });

/** Only for tasks. Links to other chats lead to the thread. */
function TaskPage() {
  const { chatId } = Route.useParams();
  const { data: chat, error } = useQuery(chatQuery(chatId));
  if (chat?.parentId === null || isChatGone(error)) {
    return <Navigate to="/" replace />;
  }
  // The key gives every task its own draft and scroll position.
  return <Chat key={chatId} chatId={chatId} />;
}
