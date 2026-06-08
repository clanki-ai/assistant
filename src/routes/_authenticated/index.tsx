import { createFileRoute, useRouteContext } from "@tanstack/react-router";

import Chat from "#/components/Chat.tsx";

export const Route = createFileRoute("/_authenticated/")({
  component: ChatPage,
});

function ChatPage() {
  const { auth } = useRouteContext({ from: "__root__" });
  if (!auth.user) return null;
  return <Chat user={auth.user} />;
}
