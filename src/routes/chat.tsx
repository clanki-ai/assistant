import { createFileRoute } from "@tanstack/react-router";

import Chat from "#/components/Chat.tsx";

export const Route = createFileRoute("/chat")({ component: ChatPage });

function ChatPage() {
  return (
    <main className="page-wrap px-4 py-8 sm:py-12">
      <div className="mb-6">
        <h1 className="display-title text-3xl font-bold text-[var(--sea-ink)] sm:text-4xl">Chat</h1>
        <p className="mt-2 max-w-2xl text-sm text-[var(--sea-ink-soft)] sm:text-base">
          Manage the ontology schema through natural language. Mutations require your approval
          before they run.
        </p>
      </div>
      <Chat />
    </main>
  );
}
