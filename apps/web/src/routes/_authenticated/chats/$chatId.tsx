import { createFileRoute } from "@tanstack/react-router";

import { Chat } from "#/components/chat/Chat.tsx";

export const Route = createFileRoute("/_authenticated/chats/$chatId")({ component: ChatPage });

function ChatPage() {
  const { chatId } = Route.useParams();
  // The key gives every chat its own draft and scroll position.
  return <Chat key={chatId} chatId={chatId} />;
}
