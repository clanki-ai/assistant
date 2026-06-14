import { createFileRoute } from "@tanstack/react-router";
import { lazy, Suspense } from "react";

const Chat = lazy(() => import("#/components/Chat.tsx"));

export const Route = createFileRoute("/_authenticated/")({
  ssr: false,
  component: ChatPage,
});

function ChatPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center bg-[var(--bg-base)]">
          <p className="demo-muted m-0 text-sm">Loading chat…</p>
        </div>
      }
    >
      <Chat />
    </Suspense>
  );
}
